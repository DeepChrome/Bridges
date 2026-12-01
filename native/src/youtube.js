/* The YouTube player, in one place.
 *
 * Pointing a WebView straight at youtube.com/embed/ID fails: the player is loaded as
 * the top-level document, so it has no embedding page and no origin to check, and it
 * refuses with "video player configuration error" and an invitation to watch on
 * YouTube. The fix is to serve a real host page — an iframe inside our own HTML, with
 * `baseUrl` giving the document a genuine origin that `origin` in the player vars
 * agrees with.
 *
 * That origin must NOT be youtube.com. The player refuses to be embedded on YouTube's
 * own domain and answers with error 152, after reaching "ready" so it looks like it
 * worked right up until it doesn't. Measured across four origins and two videos: only
 * www.youtube.com failed; netlify.app, localhost and example.org all played. Use the
 * app's own domain — see tools/ytorigins probe in the commit that added this.
 *
 * It loads the IFrame Player API rather than a bare iframe because the video-recall
 * activity has to seek: "you missed этаж — here is where it was said." A plain iframe
 * cannot be told to jump to 4:12 and stop ten seconds later.
 *
 * Some videos genuinely cannot be embedded — the owner disables it, and errors 101
 * and 150 mean exactly that. That is not a bug to work around; the player says so and
 * offers the YouTube app.
 */

import React, { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { View, Pressable, Linking, ActivityIndicator } from "react-native";
import { Text } from "./ui";
import { WebView } from "react-native-webview";

/* Owner-disabled embedding. Nothing we do on our side changes these two. */
const NO_EMBED = new Set([101, 150]);

/* The origin the player page claims. Any real domain that is not youtube.com works;
   this is the app's own, so the referrer YouTube records is honest. */
const ORIGIN = "https://bridges-jf.netlify.app";

/* YouTube's own codes, plus two of ours for the failures that happen before the
   player exists and so can never produce a YouTube code at all. */
const REASON = {
  [-1]: "The YouTube player could not be downloaded — check the connection.",
  0: "The YouTube player did not start.",
  2: "That video link is malformed.",
  5: "The player could not start on this device.",
  100: "That video is private or has been removed.",
  101: "The owner does not allow this video to be embedded.",
  150: "The owner does not allow this video to be embedded.",
};

/* How much larger than the picture the player is laid out, and how many CSS
   pixels of it are cut off above and below (see the stylesheet). */
const SHRINK = 6;
const CROP = 12;

const page = (videoId, captions) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
  html, body { margin:0; padding:0; height:100%; background:#000; overflow:hidden; }
  /* YouTube draws its own title, pause mark, logo, share arrow and a card for
     another video over the picture for about four seconds after every resume
     and every seek, whoever asked for them, and nothing in the IFrame API
     turns that off (the owner, 2026-11-30: "extremely distracting… completely
     remove all of those popups"; measured with tools/yt_chrome.mjs). They are
     drawn at fixed pixel sizes whatever the player's size. So the player is
     laid out SHRINK times larger than the picture and scaled back down: the
     video looks the same and the marks are a sixth of the size. The stage is
     also a little taller than the picture, which letterboxes the video inside
     it, and the strips above and below, where the title and the logo row now
     sit, are outside the visible page. Not while YouTube's own captions are
     on: they are drawn at the foot of the player, and the strip would cut
     their last line (cropStage below). */
  #stage { position:absolute; left:0; right:0; top:-${captions ? 0 : CROP}px; bottom:-${captions ? 0 : CROP}px; overflow:hidden; }
  #player { width:${SHRINK * 100}%; height:${SHRINK * 100}%; border:0;
            transform:scale(${1 / SHRINK}); transform-origin:0 0; }
</style>
</head>
<body>
<div id="stage"><div id="player"></div></div>
<script>
  var player = null;
  var holdTimer = null;
  var wantCaptions = ${captions ? "true" : "false"};

  function post(msg) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }

  /* Subtitles are applied, never only asked for. cc_load_policy has no
     "off": 0 means YouTube's default, and with a Russian track and hl=ru that
     default is on, so a learner who turned subtitles off found them back on
     every later video (the owner, 2026-11-17: "stay on regardless of what is
     toggled"). The captions module loads with playback — a wish recorded
     before it exists does nothing — so the page applies the wanted state
     when the player is ready and again when playing starts. Verified against
     the real player by tools/yt_captions.mjs; run it after touching this. */
  /* The speed the learner chose holds until they change it (the owner,
     2026-11-30: "when I pause the video it appears to reset the playback
     speed"). The player kept its rate through pause, resume and seek when
     measured in a desktop browser, so what resets it on the phone was not
     found; whatever it is, the chosen rate is put back whenever playing
     starts, on every position report, and when the player reports another. */
  /* That was not enough (the owner, 2026-12-01: "every time I start and stop
     the player… the speed setting resets to 1.0 even though it stays displayed
     to .5"). On the phone the player goes on *reporting* the chosen rate while
     the video itself plays at 1: asking it what its rate is finds nothing to
     put back. So the rate is set again, through another rate so the player
     cannot treat it as no change (forceRate), every time playing starts; and
     the position reports measure how fast the video is really moving against
     the clock and force it when that is not the chosen speed. */
  var wantRate = 1;
  var forcing = false;
  function forceRate() {
    if (!player || !player.setPlaybackRate || forcing) return;
    forcing = true;
    try { player.setPlaybackRate(wantRate === 1 ? 0.75 : 1); } catch (e) { /* below */ }
    setTimeout(function () {
      try { player.setPlaybackRate(wantRate); } catch (e) { /* the next start tries again */ }
      setTimeout(function () { forcing = false; }, 250);
    }, 60);
  }
  function keepRate() {
    try {
      if (player && player.getPlaybackRate && player.getPlaybackRate() !== wantRate && !forcing) player.setPlaybackRate(wantRate);
    } catch (e) { /* the next report tries again */ }
  }
  /* How fast the video is really moving: its own clock against the wall's,
     over about two seconds of steady playing. */
  var pace = null;                          // { media, wall }
  function checkPace() {
    if (!player || !player.getCurrentTime || forcing) { pace = null; return; }
    var media = player.getCurrentTime(), wall = Date.now();
    if (!pace) { pace = { media: media, wall: wall }; return; }
    var dw = (wall - pace.wall) / 1000, dm = media - pace.media;
    if (dm < 0 || dm > dw * 3) { pace = { media: media, wall: wall }; return; }   // a seek
    if (dw < 2) return;
    pace = { media: media, wall: wall };
    if (dm > 0.2 && Math.abs(dm / dw - wantRate) > 0.2) forceRate();
  }
  function cropStage() {
    var stage = document.getElementById("stage");
    if (stage) stage.style.top = stage.style.bottom = (wantCaptions ? 0 : -${CROP}) + "px";
  }
  /* The captions' language: the video's own Russian, or YouTube's translation
     of it into English (a news video, which has no transcript of ours). */
  var wantLang = "ru";
  function applyCaptions() {
    cropStage();
    if (!player || !player.setOption) return;
    try {
      if (wantCaptions) {
        if (player.loadModule) player.loadModule("captions");
        player.setOption("captions", "track", wantLang === "ru" ? { languageCode: "ru" }
          : { languageCode: "ru", translationLanguage: { languageCode: wantLang } });
      } else {
        player.setOption("captions", "track", {});
        if (player.unloadModule) player.unloadModule("captions");
      }
    } catch (e) { post({ type: "log", what: "captions: " + e.message }); }
  }

  function onYouTubeIframeAPIReady() {
    player = new YT.Player("player", {
      videoId: ${JSON.stringify(videoId)},
      playerVars: {
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        /* YouTube's own bar, title and buttons popped up over the burned-in
           subtitles on every skip (the owner, 2026-10-04: "they pop up and
           distract from the subtitles"). The app's transport under the player
           does all of it — skip, play, speed — so the player draws none, and
           no fullscreen, annotations or keyboard shortcuts either. */
        controls: 0,
        fs: 0,
        iv_load_policy: 3,
        disablekb: 1,
        /* YouTube's own Russian captions, on unless the learner turned them
           off (the owner, 2026-10-05: "Ensure subtitles are default turned
           on"). They draw inside the picture with controls off too. */
        cc_load_policy: ${captions ? 1 : 0},
        cc_lang_pref: "ru",
        hl: "ru",
        origin: ${JSON.stringify(ORIGIN)}
      },
      events: {
        onReady: function () {
          if (!wantCaptions) applyCaptions();
          post({ type: "ready", len: player.getDuration ? Math.round(player.getDuration() * 1000) : 0 });
        },
        onStateChange: function (e) {
          if (e.data === YT.PlayerState.PLAYING && !wantCaptions) applyCaptions();
          // Set again on every start, whatever the player says its rate is.
          if (e.data === YT.PlayerState.PLAYING && wantRate !== 1) forceRate();
          pace = null;
          if (e.data === YT.PlayerState.ENDED) {
            post({ type: "ended" });
            /* YouTube covers a finished video with a grid of other videos.
               Nothing is to sit on the picture (the owner, 2026-11-29: "no
               next video links"), so the end goes back to the first frame,
               paused. */
            try { player.seekTo(0, true); player.pauseVideo(); } catch (err) { /* the grid, then */ }
          }
          // Playing or paused, for the app's own play/pause button.
          if (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.PAUSED
              || e.data === YT.PlayerState.ENDED) {
            post({ type: "state", playing: e.data === YT.PlayerState.PLAYING });
          }
        },
        onPlaybackRateChange: function (e) {
          // Only the learner changes the speed. A rate the player took up by
          // itself is put back (keepRate), and never reported as theirs.
          if (forcing) return;
          if (e.data === wantRate) post({ type: "rate", rate: e.data }); else keepRate();
        },
        onError: function (e) { post({ type: "error", code: e.data }); }
      }
    });
  }

  /* Seek to a moment and optionally stop after a while — the recall replay is
     "five seconds before the word, then ten seconds of it", not the whole rest
     of the video. */
  window.brSeek = function (seconds, holdMs) {
    if (!player) return;
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    player.seekTo(Math.max(0, seconds), true);
    player.playVideo();
    if (holdMs > 0) {
      holdTimer = setTimeout(function () {
        if (player) player.pauseVideo();
        post({ type: "held" });
      }, holdMs);
    }
  };

  window.brPause = function () {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (player) player.pauseVideo();
  };

  /* A listening passage needs the position, not just the ability to jump to one:
     the learner skips five seconds back from wherever they are, and the bar has
     to move while it plays. Polled rather than pushed - the IFrame API has no
     time event - and only while playing, so a paused passage costs nothing. */
  var ticker = null;
  window.brWatch = function (on) {
    if (ticker) { clearInterval(ticker); ticker = null; }
    if (!on) return;
    ticker = setInterval(function () {
      if (!player || !player.getCurrentTime) return;
      if (player.getPlayerState && player.getPlayerState() === YT.PlayerState.PLAYING) { keepRate(); checkPace(); }
      else pace = null;
      post({ type: "time", at: Math.round(player.getCurrentTime() * 1000),
             len: player.getDuration ? Math.round(player.getDuration() * 1000) : 0 });
    }, 250);
  };

  /* Seek without restarting the hold timer: skipping inside a passage must not
     extend or cancel the stop at its end. */
  window.brSkip = function (deltaSeconds, lo, hi) {
    if (!player || !player.getCurrentTime) return;
    var at = player.getCurrentTime() + deltaSeconds;
    if (!(hi > 0) && player.getDuration) hi = player.getDuration();   // no span: the whole video
    if (at < lo) at = lo;
    if (hi > 0 && at > hi) at = hi;
    player.seekTo(at, true);
  };

  /* The app's own controls under the player (the owner, 2026-10-01: "so the
     person doesn't have to interact with the video itself"). */
  window.brToggle = function () {
    if (!player || !player.getPlayerState) return;
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (player.getPlayerState() === YT.PlayerState.PLAYING) player.pauseVideo();
    else player.playVideo();
  };
  window.brRate = function (rate) {
    wantRate = rate;
    pace = null;
    if (player && player.setPlaybackRate) player.setPlaybackRate(rate);
  };
  window.brCaptionLang = function (lang) { wantLang = lang === "en" ? "en" : "ru"; if (wantCaptions) applyCaptions(); };
  /* Captions on or off from the app's settings cog. */
  window.brCaptions = function (on) {
    wantCaptions = !!on;
    applyCaptions();
  };
  /* A seek from the scrubber: to the moment, keeping whether it was playing. */
  window.brSeekTo = function (seconds) {
    if (!player || !player.seekTo) return;
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    player.seekTo(Math.max(0, seconds), true);
  };

  /* Distinguish the three ways this fails before a player exists, because they
     have different fixes: the script never arrived, the script arrived but the
     API never called us back, or the page itself threw. */
  window.addEventListener("error", function (e) {
    post({ type: "log", what: "js error: " + (e.message || "?") });
  });

  setTimeout(function () {
    if (!player) post({ type: "error", code: window.YT ? 0 : -1 });
  }, 12000);
</script>
<script
  src="https://www.youtube.com/iframe_api"
  onerror="post({ type: 'error', code: -1 })"
  onload="post({ type: 'log', what: 'iframe_api loaded' })"></script>
</body>
</html>`;

export const YouTube = forwardRef(function YouTube(
  { videoId, onReady, onEnded, onError, onTime, onState, onRate, theme, captions = true }, ref
) {
  // The page is built once: captions change later through `captions()`, not a
  // reload, which would restart the video.
  const html = useRef(page(videoId, captions)).current;
  const web = useRef(null);
  const isReady = useRef(false);
  const queued = useRef(null);
  // A subtitle switch flipped before the player exists is kept, not dropped.
  const queuedCc = useRef(null);
  const [failed, setFailed] = useState(null);
  const [loading, setLoading] = useState(true);

  const runSeek = (ms, holdMs) => {
    web.current.injectJavaScript(
      `window.brSeek(${(ms || 0) / 1000}, ${holdMs}); true;`
    );
  };

  useImperativeHandle(ref, () => ({
    /* Milliseconds in, because that is what the transcript index stores.
       A seek asked for before the player exists is held, not dropped: the WebView
       mounts instantly but the player takes a second or two, and that gap is
       exactly when a learner taps a word. */
    seek(ms, holdMs = 0) {
      if (!web.current) return;
      if (!isReady.current) { queued.current = [ms, holdMs]; return; }
      runSeek(ms, holdMs);
    },
    pause() {
      if (!web.current) return;
      web.current.injectJavaScript("window.brPause(); true;");
    },
    /* Skip within a passage, clamped to its own span so five seconds back at the
       start does not drop the learner into the middle of the video before it. */
    skip(deltaMs, loMs, hiMs) {
      if (!web.current || !isReady.current) return;
      web.current.injectJavaScript(
        `window.brSkip(${deltaMs / 1000}, ${(loMs || 0) / 1000}, ${(hiMs || 0) / 1000}); true;`);
    },
    /* Start or stop the position reports that feed onTime. */
    watch(on) {
      if (!web.current) return;
      web.current.injectJavaScript(`window.brWatch(${on ? "true" : "false"}); true;`);
    },
    /* Play if paused, pause if playing; `onState` reports which it became. */
    toggle() {
      if (!web.current || !isReady.current) return;
      web.current.injectJavaScript("window.brToggle(); true;");
    },
    /* A playback rate the IFrame API offers (0.25–2); `onRate` reports it. */
    rate(r) {
      if (!web.current || !isReady.current) return;
      web.current.injectJavaScript(`window.brRate(${Number(r)}); true;`);
    },
    /* YouTube's Russian captions on or off. */
    captions(on) {
      if (!web.current) return;
      if (!isReady.current) { queuedCc.current = !!on; return; }
      web.current.injectJavaScript(`window.brCaptions(${on ? "true" : "false"}); true;`);
    },
    /* The captions in Russian, or in YouTube's English translation of them. */
    captionLang(lang) {
      if (!web.current || !isReady.current) return;
      web.current.injectJavaScript(`window.brCaptionLang(${JSON.stringify(lang)}); true;`);
    },
    /* To a moment, as the scrubber asks, without changing play or pause. */
    seekTo(ms) {
      if (!web.current || !isReady.current) return;
      web.current.injectJavaScript(`window.brSeekTo(${(ms || 0) / 1000}); true;`);
    },
  }), []);

  if (failed !== null) {
    const why = REASON[failed] || "The video could not be played here.";
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center",
                     padding: 20, backgroundColor: "#000" }}>
        <Text style={{ color: "#fff", fontSize: 14, textAlign: "center",
                       marginBottom: 6 }}>
          {why}
        </Text>
        <Text style={{ color: "#8a8a8a", fontSize: 11, marginBottom: 14 }}>
          {`error ${failed}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => Linking.openURL(`https://www.youtube.com/watch?v=${videoId}`)}
          style={{ paddingHorizontal: 18, paddingVertical: 12, borderRadius: 99,
                   backgroundColor: "#fff" }}
        >
          <Text style={{ color: "#000", fontWeight: "700" }}>Open in YouTube</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <WebView
        ref={web}
        source={{ html, baseUrl: ORIGIN }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        style={{ backgroundColor: "#000" }}
        onMessage={(e) => {
          let msg = null;
          try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
          // Onto the Metro console: a player that fails on the device cannot be
          // debugged from the machine any other way. Position reports are the one
          // exception — four a second would bury everything else.
          if (msg.type !== "time" && msg.type !== "state") console.log("[youtube]", JSON.stringify(msg));
          if (msg.type === "ready") {
            isReady.current = true;
            setLoading(false);
            if (queued.current) {
              runSeek(queued.current[0], queued.current[1]);
              queued.current = null;
            }
            if (queuedCc.current !== null) {
              web.current.injectJavaScript(`window.brCaptions(${queuedCc.current ? "true" : "false"}); true;`);
              queuedCc.current = null;
            }
            onReady && onReady(msg.len || 0);
          }
          else if (msg.type === "time") { onTime && onTime(msg.at, msg.len || 0); }
          else if (msg.type === "state") { onState && onState(msg.playing); }
          else if (msg.type === "rate") { onRate && onRate(msg.rate); }
          else if (msg.type === "held") { onEnded && onEnded(); }
          else if (msg.type === "ended") { onEnded && onEnded(); }
          else if (msg.type === "error") {
            setLoading(false);
            setFailed(msg.code);
            onError && onError(msg.code, NO_EMBED.has(msg.code));
          }
        }}
      />
      {loading ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                       alignItems: "center", justifyContent: "center" }}
              pointerEvents="none">
          <ActivityIndicator color="#fff" />
        </View>
      ) : null}
    </View>
  );
});

export default YouTube;
