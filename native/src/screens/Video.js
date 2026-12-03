/* The video player: the bare picture and its taps, the bar and cog under it,
   the cog's sheet, and the page the transcript rolls under. */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Pressable, Linking, BackHandler, useWindowDimensions, Platform } from "react-native";
import Svg, { Path } from "react-native-svg";
import * as ScreenOrientation from "expo-screen-orientation";
import { setStatusBarHidden } from "expo-status-bar";
import { YouTube } from "../youtube";
import { useSession } from "../session";
import { useTheme, radius, space } from "../theme";
import { Screen, List, Row, Btn, Pill, Muted, Title, Sheet, Text, COG_PATH, RowText, ToggleRow, IconButton } from "../ui";
import { markComponent, videoById, videoWatched, unitById, transcriptOf, transcriptEnOf, nextRoute, idxOfWord,
         goalOpts } from "../data";
import { tackOn } from "@core/queue";
import { StackActions } from "@react-navigation/native";
import { Transcript } from "../transcript";
import { useWords } from "../words";
import { libraryState, setLibraryState, openedVideo, setVideoPosition, videoPosition } from "../immerse";
import { releaseAudio } from "../audio";
import { useRemote, useKeepPlaying } from "../remote";
import { today } from "@core/util";
import { newCard, cardFor } from "@core/scheduler";
import { short, minutes, clock, isFave, toggleFave, skipMsOf, DEFAULT_SKIP } from "../video";
import { Heart } from "./Immerse";
import { filmOf, momentDue, preDue, markLabel, gapped, optionsOf, rightWord, MOMENT_LEAD_MS } from "../films";
import { RuInput } from "../keyboard";
import { Linked } from "../words";

/* The player's own controls (the owner, 2026-10-01: "skip back 5 seconds,
   forward 5, play/pause (same button)… simple speed controls so the person
   doesn't have to interact with the video itself"). The speeds are the IFrame
   API's own steps; the label is the rate the player reports back. */
export const VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
/* Two taps on one side of the picture inside this are a skip, YouTube's own
   gesture (the owner, 2026-11-18): the left side back, the right side
   forward, by the seconds set in Settings (video.js skipMsOf). */
export const DOUBLE_TAP_MS = 300;

/* What a press on the transport does. */
export function videoActions(player, rate, onRate) {
  const k = Math.max(0, VIDEO_SPEEDS.indexOf(rate));
  return {
    step: (d) => {
      const next = VIDEO_SPEEDS[Math.min(VIDEO_SPEEDS.length - 1, Math.max(0, k + d))];
      if (next === rate) return;
      onRate(next);
      if (player.current) player.current.rate(next);
    },
    skip: (ms) => { if (player.current) player.current.skip(ms, 0, 0); },
    toggle: () => { if (player.current) player.current.toggle(); },
  };
}

/* Nothing is drawn on the picture (the owner, 2026-11-29: "zero popups or
   controls floating on the screen of any kind… Just the standard main controls
   of tap the middle to pause and double tap the sides to fast forward and
   rewind. Have everything else cleanly hidden in a controls cogwheel below
   the player. That way when we pause, we can still clearly see the video and
   subtitles provided by the video"). The buttons that sat in its corners
   (2026-10-05) covered the burned-in subtitles exactly when a learner paused
   to read them.

   So the picture is one invisible touch layer, in thirds: a tap in the middle
   pauses or plays at once; two taps on a side third inside DOUBLE_TAP_MS skip
   back or forward by the Settings amount, and a single tap there pauses or
   plays once that window has passed. No flash, no icon, no bar. The WebView
   under it never sees a touch, so YouTube draws nothing of its own either. */
export function VideoOverlay({ player, skipMs = DEFAULT_SKIP * 1000 }) {
  const [width, setWidth] = useState(0);
  const last = useRef({ t: 0, side: null });
  const single = useRef(null);
  useEffect(() => () => { if (single.current) clearTimeout(single.current); }, []);
  const toggle = () => { if (player.current) player.current.toggle(); };
  const secs = Math.round(skipMs / 1000);
  const onTap = (e) => {
    const x = e && e.nativeEvent ? e.nativeEvent.locationX : undefined;
    const side = width > 0 && typeof x === "number"
      ? (x < width / 3 ? "left" : x > (2 * width) / 3 ? "right" : null) : null;
    if (single.current) { clearTimeout(single.current); single.current = null; }
    if (!side) { last.current = { t: 0, side: null }; toggle(); return; }
    const now = Date.now();
    if (last.current.side === side && now - last.current.t < DOUBLE_TAP_MS) {
      last.current = { t: 0, side: null };
      if (player.current) player.current.skip(side === "left" ? -skipMs : skipMs, 0, 0);
      return;
    }
    last.current = { t: now, side };
    single.current = setTimeout(() => { single.current = null; last.current = { t: 0, side: null }; toggle(); },
      DOUBLE_TAP_MS);
  };
  return (
    <Pressable testID="video-touch" accessibilityLabel="Play or pause"
               accessibilityHint={`Double tap the left side to go back ${secs} seconds, the right side to go forward`}
               style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
               onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
               onPress={onTap} />
  );
}

/* Under the picture, never on it: where the video is, a place to drag to
   somewhere else, and the cog that holds every other control. The seek happens
   on release, once — a seek per move would make the player chase the finger
   and stutter. The position arrives through `onTick` rather than a prop, so
   four reports a second redraw this and nothing else on the screen. */
export function VideoBar({ player, onTick, length = 0, onCog }) {
  const t = useTheme();
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(length);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState(null);
  useEffect(() => onTick && onTick((ms, l) => { setPos(ms); if (l > 0) setLen(l); }), [onTick]);
  const frac = (x) => Math.min(1, Math.max(0, x / Math.max(1, width)));
  const shown = drag !== null ? drag : (len > 0 ? Math.min(1, pos / len) : 0);
  const at = drag !== null ? drag * len : pos;
  return (
    <View testID="video-bar" style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
      <View testID="video-scrub" accessibilityRole="adjustable" accessibilityLabel="Position in the video"
            accessibilityValue={{ min: 0, max: Math.round(len / 1000), now: Math.round(pos / 1000) }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => len > 0}
            onResponderTerminationRequest={() => false}
            onResponderGrant={(e) => setDrag(frac(e.nativeEvent.locationX))}
            onResponderMove={(e) => setDrag(frac(e.nativeEvent.locationX))}
            onResponderRelease={(e) => {
              const ms = Math.round(frac(e.nativeEvent.locationX) * len);
              setDrag(null);
              setPos(ms);
              if (player.current) player.current.seekTo(ms);
            }}
            onResponderTerminate={() => setDrag(null)}
            style={{ flex: 1, height: 44, justifyContent: "center" }}>
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: t.surface3 }}>
          <View style={{ width: `${shown * 100}%`, height: "100%", borderRadius: 2, backgroundColor: t.brand }} />
        </View>
        <View pointerEvents="none"
              style={{ position: "absolute", top: 16, left: Math.max(0, shown * width - 6), width: 12, height: 12,
                       borderRadius: 6, backgroundColor: t.brand }} />
      </View>
      <Muted testID="video-clock" size={12}>{`${clock(at)} / ${clock(len)}`}</Muted>
      <IconButton testID="video-cog" label="Video controls" onPress={onCog}>
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={t.ink2} strokeWidth={2}
             strokeLinecap="round" strokeLinejoin="round"><Path d={COG_PATH} /></Svg>
      </IconButton>
    </View>
  );
}

/* The cog's sheet: every control that is not a tap on the picture. Speed,
   subtitles, a film's stops, full screen, back to the start, and the way to
   YouTube. Resolution and audio-only are not here because the embedded player
   offers neither. */
export function VideoSettings({ videoId, at, captions, onCaptions, onClose, stops, onStops,
                                player, rate = 1, onRate, full, onFull, onRestart }) {
  const t = useTheme();
  const { step } = videoActions(player || { current: null }, rate, onRate || (() => {}));
  const sign = (d, id, label) => (
    <IconButton testID={id} label={label} onPress={() => step(d)}>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={t.ink} strokeWidth={2.2}
           strokeLinecap="round"><Path d={d < 0 ? "M6 12h12" : "M12 6v12M6 12h12"} /></Svg>
    </IconButton>
  );
  return (
    <Sheet testID="video-settings" onClose={onClose}
           footer={<Btn block kind="pri" label="Done" style={{ marginTop: 14 }} onPress={onClose} />}>
      <List>
        {onRate ? (
          <Row>
            <RowText title="Speed" bold={false} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {sign(-1, "video-slower", "Slower")}
              <Text testID="video-rate" accessibilityLabel={`Speed ${rate} times`}
                    style={{ color: t.ink, fontWeight: "600", minWidth: 44, textAlign: "center" }}>{`${rate}×`}</Text>
              {sign(1, "video-faster", "Faster")}
            </View>
          </Row>
        ) : null}
        <ToggleRow title="Subtitles" testID="video-captions" value={captions} onValueChange={onCaptions} />
        {onStops ? <ToggleRow title="Pause at key lines" testID="video-stops" value={stops} onValueChange={onStops} /> : null}
        {onFull ? (
          <Row testID={full ? "video-exit-full" : "video-maximise"} onPress={() => { onFull(!full); onClose(); }}>
            <RowText title={full ? "Exit full screen" : "Full screen"} bold={false} />
          </Row>
        ) : null}
        {onRestart ? (
          <Row testID="video-restart" onPress={() => { onRestart(); onClose(); }}>
            <RowText title="From the start" bold={false} />
          </Row>
        ) : null}
        <Row testID="video-youtube"
             onPress={() => Linking.openURL(`https://www.youtube.com/watch?v=${videoId}&t=${Math.floor((at || 0) / 1000)}s`)}>
          <RowText title="Watch on YouTube" bold={false} />
        </Row>
      </List>
    </Sheet>
  );
}

/* A stop at one of a film's lines (films.js). Before the line (`pre`): what
   to listen for, and the question if it has one, so the line is heard with
   something to catch. After it: the check — a question about what was meant,
   the line with a word out to choose, or the word to write — and only once
   that is answered the whole line, its English and the one thing it shows.
   A sheet, not something drawn over the picture: the picture is a WebView
   and full screen is its own. Nothing is graded. */
function MomentCard({ m, phase, done, onAnswered, onAgain, onContinue }) {
  const t = useTheme();
  const check = m.check || null;
  if (phase === "pre") {
    return (
      <Sheet testID="video-moment-pre" title="Coming up" onClose={onContinue}
             footer={<Btn block kind="pri" testID="video-moment-listen" label="Listen" style={{ marginTop: 14 }} onPress={onContinue} />}>
        <Text testID="video-moment-pre-text" style={{ color: t.ink, fontSize: 17 }}>{m.pre}</Text>
        {check && check.kind === "choice" ? <Muted style={{ marginTop: 10 }}>{check.ask}</Muted> : null}
      </Sheet>
    );
  }
  return (
    <Sheet testID="video-moment" title={markLabel(m)} onClose={onContinue} maxHeight="88%"
           footer={
             <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
               <Btn kind="plain" testID="video-moment-again" label="Hear it again" style={{ flex: 1 }} onPress={onAgain} />
               <Btn kind="pri" testID="video-moment-continue" label="Continue" style={{ flex: 1 }} onPress={onContinue} />
             </View>}>
      <MomentBody m={m} done={done} onAnswered={onAnswered} />
    </Sheet>
  );
}
/* The check and what follows it. Its own component, holding its own state:
   a sheet's owner changing state does not redraw the sheet under test (§30be). */
function MomentBody({ m, done, onAnswered }) {
  const t = useTheme();
  const check = m.check || null;
  const options = useMemo(() => optionsOf(check), [check]);
  const [picked, setPicked] = useState(null);       // an option's index, or the typed text
  const [text, setText] = useState("");
  const settled = done || picked !== null || !check;
  const answer = (v) => { if (settled) return; setPicked(v); onAnswered(); };
  const right = check && check.kind === "type" && rightWord(check, picked);
  return (
    <View>
      {/* The line: whole once settled, with its gap until then; a question
          about the meaning shows no line at all, or it would be read. */}
      {settled ? <Linked text={m.ru} size={20} testID="video-moment-ru" />
        : check.kind !== "choice" ? <Text testID="video-moment-gap" style={{ color: t.ink, fontSize: 20 }}>{gapped(m)}</Text>
        : <Text testID="video-moment-ask" style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{check.ask}</Text>}
      {check && check.kind !== "type" && !(done && picked === null) ? (
        <View testID="video-moment-options" style={{ gap: 8, marginTop: 14 }}>
          {options.map((o, k) => (
            <Btn key={o.label} block testID={`video-moment-opt-${k}`} label={o.label}
                 kind={picked === null ? "plain" : o.right ? "good" : k === picked ? "bad" : "plain"}
                 disabled={picked !== null && !o.right && k !== picked}
                 onPress={() => answer(k)} />
          ))}
        </View>
      ) : null}
      {check && check.kind === "type" && !settled ? (
        <View style={{ marginTop: 14 }}>
          <RuInput value={text} onChangeText={setText} onSubmit={() => answer(text)} testID="video-moment-input" />
          <Btn block kind="pri" testID="video-moment-check" label="Check" style={{ marginTop: 10 }}
               disabled={!text.trim()} onPress={() => answer(text)} />
        </View>
      ) : null}
      {check && check.kind === "type" && picked !== null ? (
        <View style={{ flexDirection: "row", marginTop: 10 }}>
          <Pill tone={right ? "good" : "bad"} testID="video-moment-verdict">{right ? "Correct" : `It was «${check.word}»`}</Pill>
        </View>
      ) : null}
      {settled ? (
        <>
          <Muted style={{ marginTop: 10 }}>{m.en}</Muted>
          {m.point ? <Text testID="video-moment-point" style={{ color: t.ink, marginTop: 12 }}>{m.point}</Text> : null}
        </>
      ) : null}
    </View>
  );
}
/* Five seconds of lead-in, ten seconds of playback: enough to hear the run-up to
   the word rather than landing on top of it. */
const LEAD_MS = 5000;
const HOLD_MS = 10000;
// A sentence is played from just before it, and not stopped: it is heard in its place.
const LINE_LEAD_MS = 800;

/* Opened from a dictionary entry at a moment (`word`, `at`): the word is the
   focus from the start, at that occurrence. */
function focusAt(v, params) {
  const occ = params.word && v.words[params.word];
  if (!occ || !occ.length) return null;
  const k = Math.max(0, occ.findIndex((o) => o.t === params.at));
  return { word: params.word, k, n: occ.length, ...occ[k] };
}

/* What the screen shows for a route: the library entry, or for a unit's episode
   the entry with the unit's own heard words first — every word the unit teaches
   that the episode says, then what else it says. Never a word it does not say. */
export function videoFor(params) {
  const unit = params.unitId ? unitById(params.unitId) : null;
  let v = params.videoId ? videoById(params.videoId)
        : unit && unit.v ? (videoById(unit.v.id) || {
            id: unit.v.id, title: unit.v.title, ch: unit.v.ch, dur: unit.v.dur, words: {} })
        : null;
  if (!v) return null;
  const owner = v.unit ? unitById(v.unit) : unit;
  if (owner && owner.v && owner.v.id === v.id && owner.v.heard) {
    const words = { ...owner.v.heard };
    for (const w in (v.words || {})) if (!(w in words)) words[w] = v.words[w];
    v = { ...v, unit: owner.id, words };
  }
  return v;
}

export function Video({ route, navigation }) {
  const { st, update } = useSession();
  const t = useTheme();
  const wordsCtx = useWords();
  const params = route.params || {};
  const v = videoFor(params);
  const [focus, setFocus] = useState(() => (v ? focusAt(v, params) : null));
  /* Opened at a moment with no word to focus — a sentence from the video
     (prep.js VideoLines): the player starts a breath before it and plays on. */
  const at = !focus && typeof params.at === "number" ? params.at : null;
  /* Otherwise it picks up where it was stopped (immerse.js; the owner,
     2026-10-01: "continue exactly where you're at"). The video plays on
     arrival (the owner, 2026-10-06: "start automatically playing the video
     (no play video button)"); the summary before it is where one decides. */
  const resumeAt = useMemo(() => (v && !focus && at === null ? videoPosition(v.id) : 0), [v && v.id]);
  const [playing, setPlaying] = useState(true);
  // Whether the video itself is playing, and how fast, as the player reports.
  const [running, setRunning] = useState(false);
  const [rate, setRate] = useState(1);
  const player = useRef(null);
  // A moment asked for before the player exists is held for onReady.
  const pending = useRef(focus ? [Math.max(0, focus.t - LEAD_MS), HOLD_MS]
                         : at !== null ? [Math.max(0, at - LINE_LEAD_MS), 0]
                         : resumeAt ? [resumeAt, 0] : null);
  useEffect(() => { if (v) openedVideo(v.id); }, [v && v.id]);
  /* The audio on this screen belongs to the video, not to us. Whatever a lesson
     left holding the session is handed back before the player loads, or the
     WebView plays silently and has no way to say why (the owner, 2026-09-10).
     Done here rather than only on the way out of a lesson because the order of
     unmount and mount is not ours to rely on. */
  useEffect(() => { releaseAudio(); }, []);
  /* English under the transcript: on unless the learner turned it off (the
     owner, 2026-10-05: "by default it will track and show the English"),
     the choice kept with the library's. */
  const [showEn, setShowEn] = useState(() => libraryState().en !== false);
  const [pos, setPos] = useState(0);
  /* Maximised: the same player — it is never remounted, so it keeps playing
     where it was. Held upright, the video takes the top half and the
     transcript the bottom; turned sideways, the video takes the whole screen
     (the owner, 2026-10-05). The header, tab bar and status bar get out of
     the way either way, and Back leaves full screen before the video. */
  const [full, setFull] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();
  const sideways = winW > winH;
  const halfScript = full && !sideways;
  // The transcript follows the position except while the picture fills the screen.
  const scriptOn = useRef(false);
  scriptOn.current = !(full && sideways);
  // The overlay's position, outside React's tree: four a second would
  // otherwise redraw the whole page under the player.
  const ticks = useRef(new Set());
  const onTick = useCallback((f) => { ticks.current.add(f); return () => ticks.current.delete(f); }, []);
  const lastAt = useRef(0);
  /* A film's part stops on its moments (films.js; the owner, 2026-11-28:
     "pause at parts if needed that illustrate a point"): just after the line
     has been said the video pauses and the line is shown with its English and
     the one thing it shows. Each moment once a viewing — "Hear it again"
     plays it and stops on it once more — and off behind the cog for a
     learner who wants the film straight through. */
  const film = v ? filmOf(v.id) : null;
  const moments = film ? film.part.moments || [] : [];
  const [stops, setStops] = useState(() => libraryState().stops !== false);
  const shownMoments = useRef(new Set());
  const shownPre = useRef(new Set());
  // The stop on screen: which moment, and which side of its line.
  const [moment, setMoment] = useState(null);       // { k, phase: "pre" | "post" }
  // The moments whose check has been answered this viewing: their marks go quiet.
  const [answered, setAnswered] = useState(() => new Set());
  const marks = useMemo(() => moments.map((m, k) => ({ at: m.t + MOMENT_LEAD_MS, label: markLabel(m), done: answered.has(k) })),
    [moments, answered]);
  const stopsOn = useRef(false);
  stopsOn.current = stops && moments.length > 0;
  const onTime = (ms, len) => {
    lastAt.current = ms;
    if (stopsOn.current) {
      // Before the line, where the moment has something to say first…
      const p = preDue(moments, ms, shownPre.current);
      if (p >= 0) {
        shownPre.current.add(p);
        if (player.current) player.current.pause();
        setMoment({ k: p, phase: "pre" });
        return;
      }
      // …and after it, its check.
      const k = momentDue(moments, ms, shownMoments.current);
      if (k >= 0) {
        shownMoments.current.add(k);
        if (player.current) player.current.pause();
        setMoment({ k, phase: "post" });
      }
    }
    if (v) setVideoPosition(v.id, ms, len || (v.dur ? v.dur * 1000 : 0));
    for (const f of ticks.current) f(ms, len);
    if (scriptOn.current) setPos(ms);
  };
  /* Subtitles: YouTube's Russian captions, on unless turned off in the cog
     ("Ensure subtitles are default turned on"); kept with the library's state. */
  const [captions, setCaptions] = useState(() => libraryState().cc !== false);
  const [cog, setCog] = useState(false);
  const setCc = (on) => {
    setCaptions(on);
    setLibraryState({ cc: on });
    if (player.current) player.current.captions(on);
  };
  useEffect(() => {
    if (player.current) player.current.watch(playing);
    return () => { if (player.current) player.current.watch(false); };
  }, [playing]);
  /* The tab bar is not touched here: Video is a run (fullscreen.js), so the
     tabs are already hidden. Setting `tabBarStyle` on the parent from here
     overrode App.js's computed style for good — a key set to undefined still
     overrides — and left that tab's bar unstyled after one full-screen view. */
  useEffect(() => {
    if (full) {
      /* Free to turn: upright is the half-and-half view, sideways the picture
         alone. On Android by the sensor (SCREEN_ORIENTATION_SENSOR, 4), which
         turns whatever the phone's rotation lock says, as a video player
         should, and not upside down — `ALL` is full-sensor and on the
         emulator stood the video on its head. */
      (Platform.OS === "android"
        ? ScreenOrientation.lockPlatformAsync({ screenOrientationConstantAndroid: 4 })
        : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.ALL)).catch(() => {});
      setStatusBarHidden(true, "fade");
      navigation.setOptions && navigation.setOptions({ headerShown: false });
    }
    const back = full ? BackHandler.addEventListener("hardwareBackPress", () => { setFull(false); return true; }) : null;
    return () => {
      if (back) back.remove();
      if (!full) return;
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      setStatusBarHidden(false, "fade");
      // Every stack registers Video with its header shown (titled, App.js).
      navigation.setOptions && navigation.setOptions({ headerShown: true });
    };
  }, [full]);
  // Full screen belongs to a playing video; if the player goes away, so does it.
  useEffect(() => { if (!playing && full) setFull(false); }, [playing, full]);
  /* A headset's or a car's keys, on the transport's own buttons (the owner,
     2026-11-17): play/pause on the player's, skip on back and forward five
     seconds (src/remote.js). The WebView has no media session of its own, so
     without this nothing outside the screen could reach the video. */
  const skipMs = skipMsOf(st);
  useRemote(!!v && playing, v ? v.title : "", running, {
    toggle: () => { if (player.current) player.current.toggle(); },
    play: () => { if (player.current && !running) player.current.toggle(); },
    pause: () => { if (player.current) player.current.pause(); },
    forward: () => { if (player.current) player.current.skip(skipMs, 0, 0); },
    back: () => { if (player.current) player.current.skip(-skipMs, 0, 0); },
  });
  // On with the screen off or another app in front (remote.js; not in the store build).
  useKeepPlaying(!!v && playing, v ? v.title : "");
  if (!v) return null;
  const script = transcriptOf(v.id);
  const seekTo = (ms) => {
    setPlaying(true);
    setPos(ms);
    if (player.current) player.current.seek(ms, 0);
    else pending.current = [ms, 0];
  };

  const unit = v.unit ? unitById(v.unit) : null;
  const watched = videoWatched(st, v);
  const mined = st.mined || {};

  /* Mining a word: into the review set, with the video and the second it was
     said, so nothing about where it came from is lost. Keyed on the Russian
     string like every other piece of learner state (rule 20.4).

     "Add to review" has to mean the scheduler owns it. `pinned` alone did not:
     its only reader is the Study picker's Trouble set, so a mined word was
     never due, never counted by "Review · N due", and never topped a quiz up —
     the button reported something that had not happened. So the word also gets
     a card, new and due today, exactly the shape the v1 migration gives a word
     with no measured memory. An existing card is left alone: mining a word you
     are already studying must not reset its schedule. */
  const mine = (f) => update((prev) => {
    const seen = { ...(prev.seen || {}) };
    if (!seen[f.word]) {
      seen[f.word] = { recognise: newCard(Date.now()) };
    }
    return {
      ...prev,
      seen,
      pinned: (prev.pinned || []).includes(f.word) ? prev.pinned
        : (prev.pinned || []).concat([f.word]),
      mined: { ...(prev.mined || {}), [f.word]: { v: v.id, t: f.t, s: f.s } },
    };
  });

  /* A mark pressed in the transcript: its stop, there and then — the check if
     it has not been answered, the line and what it shows if it has. */
  const openMark = (k) => {
    if (player.current) player.current.pause();
    shownMoments.current.add(k);
    shownPre.current.add(k);
    setMoment({ k, phase: "post" });
  };

  const jump = (ms, hold = HOLD_MS) => {
    const at = Math.max(0, ms - (hold ? LEAD_MS : 0));
    if (player.current) player.current.seek(at, hold);
    else pending.current = [at, hold];      // the player is still mounting; run it on ready
  };

  /* Continue marks the video watched and goes on to its questions; with none,
     back to wherever the summary was opened from. A unit's episode also
     counts for its lessons. Opened through the summary, the questions' end
     pops past it too. */
  const finish = () => {
    /* The state as it will be once this video is marked — computed once, from
       `st`, and handed to the store; the update has not landed when `onward`
       is read, so it is read off the same value. */
    const own = unit && unit.v && unit.v.id === v.id;
    const marked = (s) => {
      let next = { ...s, watched: { ...(s.watched || {}), [v.id]: today() } };
      /* The words this video says that the learner has not met join today's
         pile (core/queue.js tackOn; the owner, 2026-11-19: "any time a user
         gets exposed to new words in an immersion video, that can become part
         of their main stack… flag those words as eligible for the person's
         general review stack"). The cards before the video (VideoSummary's
         list round) are a separate thing and unchanged. */
      const fresh = Object.keys(v.words || {}).filter((w) => idxOfWord(w) >= 0 && !cardFor((s.seen || {})[w]));
      next = tackOn(next, fresh, Date.now(), goalOpts(next));
      return own ? markComponent(next, unit, params.index || 0, "video") : next;
    };
    update(marked);
    if (player.current) player.current.pause();
    const behind = params.viaSummary ? 2 : 1;
    /* A unit's video with no questions goes on along the path, as its
       questions' Continue does (2026-10-09). */
    const onward = own ? nextRoute(marked(st)) : null;
    if (v.quiz && v.quiz.length) {
      navigation.navigate("VideoQuiz",
        { videoId: v.id, unitId: params.unitId, index: params.index, depth: behind + 1 });
    } else if (onward && navigation.pop) {
      navigation.pop(behind);
      navigation.dispatch(StackActions.push(...onward));
    } else if (navigation.pop) navigation.pop(behind);
    else navigation.goBack();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* The player sits above the scrolling page once it plays, so the
          video stays in view while the transcript or the word list is read,
          and so maximising it is a change of style rather than a new player
          (a WebView moved to another parent reloads, and the video with it). */}
      {playing ? (
        <View testID={full ? "video-full" : "video-pinned"}
              style={full
                ? { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, elevation: 10,
                    backgroundColor: "#000" }
                : { paddingHorizontal: space.pad, paddingTop: space.pad, paddingBottom: 4, backgroundColor: t.bg }}>
          <View style={full && sideways ? { flex: 1, backgroundColor: "#000" }
                       : full ? { backgroundColor: "#000" }
                       : { aspectRatio: 16 / 9, borderRadius: radius.md, overflow: "hidden", backgroundColor: "#000" }}>
            <View style={full && !sideways ? { width: "100%", aspectRatio: 16 / 9 } : { flex: 1 }}>
              <YouTube
                ref={player}
                videoId={v.id}
                captions={captions}
                onTime={onTime}
                onState={setRunning}
                onRate={setRate}
                onReady={(len) => {
                  if (len > 0) for (const f of ticks.current) f(lastAt.current, len);
                  if (pending.current != null) {
                    player.current && player.current.seek(pending.current[0], pending.current[1]);
                    pending.current = null;
                  }
                  if (player.current) player.current.watch(true);
                }}
              />
              <VideoOverlay player={player} skipMs={skipMs} />
            </View>
          </View>
          {/* Sideways and full, the picture is alone; Back leaves it. */}
          {full && sideways ? null : (
            <View style={full ? { backgroundColor: t.bg, paddingHorizontal: space.pad } : null}>
              <VideoBar player={player} onTick={onTick} length={v.dur ? v.dur * 1000 : 0} onCog={() => setCog(true)} />
            </View>
          )}
          {halfScript ? (
            <View testID="video-half-script" style={{ flex: 1, backgroundColor: t.bg, paddingHorizontal: space.pad }}>
              {script && script.length
                ? <Transcript fill lines={script} position={pos} onSeek={seekTo} marks={marks} onMark={openMark}
                              en={transcriptEnOf(v.id)} showEn={showEn}
                              onToggleEn={() => { setShowEn(!showEn); setLibraryState({ en: !showEn }); }}
                              onWord={(w) => { if (player.current) player.current.pause(); if (wordsCtx) wordsCtx.open(w); }} />
                : <Muted style={{ marginTop: 12 }}>No transcript for this one.</Muted>}
            </View>
          ) : null}
        </View>
      ) : null}
      {cog ? <VideoSettings videoId={v.id} at={lastAt.current} captions={captions}
                            onCaptions={setCc} onClose={() => setCog(false)}
                            stops={stops} onStops={moments.length ? (on) => { setStops(on); setLibraryState({ stops: on }); } : null}
                            player={player} rate={rate} onRate={setRate} full={full} onFull={setFull}
                            onRestart={() => { if (player.current) player.current.seek(0, 0); else pending.current = [0, 0]; }} /> : null}
      {moment && moments[moment.k] ? (
        <MomentCard key={`${moment.k}:${moment.phase}`} m={moments[moment.k]} phase={moment.phase}
                    done={answered.has(moment.k)}
                    onAnswered={() => setAnswered((was) => new Set(was).add(moment.k))}
                    onAgain={() => {
                      // Heard once more, and stopped on once more.
                      shownMoments.current.delete(moment.k);
                      shownPre.current.add(moment.k);
                      const at = Math.max(0, moments[moment.k].t - 300);
                      setMoment(null);
                      setPlaying(true);
                      if (player.current) { player.current.seek(at, 0); if (!running) player.current.toggle(); }
                    }}
                    onContinue={() => { setMoment(null); if (player.current && !running) player.current.toggle(); }} />
      ) : null}
    {/* The page is the player and the transcript rolling under it, and one
        way on (the owner, 2026-10-05: "video page just have the video player
        and the transcript rolling… at the bottom of the page, there will be a
        continue button"). What the video holds — its words, their scores,
        its sentences — is the next screen, VideoSummary; its questions the
        one after. */}
    <Screen scroll={false} fill footer={
      <Btn block kind="pri" testID="video-continue" label="Continue" onPress={finish} />}>
      {/* A screen that does not scroll has no padding of its own (ui.js
          Screen), and the title and transcript sat against the glass (read
          off the emulator, 2026-11-28). */}
      <View testID="video-page" style={{ flex: 1, paddingHorizontal: space.pad }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <View style={{ flex: 1 }}>
          {film ? (
            <Title sub={[`${film.film.title} · Part ${film.part.n} of ${film.film.parts.length}`, minutes(v.dur),
                         watched ? "watched" : null].filter(Boolean).join(" · ")}>
              {film.part.title}
            </Title>
          ) : (
            <Title sub={[v.ch, minutes(v.dur), unit ? unit.name : null, watched ? "watched" : null].filter(Boolean).join(" · ")}>
              {short(v.title)}
            </Title>
          )}
        </View>
        <Heart on={isFave(st, v.id)} testID={`fave-${v.id}`} size={44}
               onPress={() => update((p) => toggleFave(p, v.id))} />
      </View>
      {/* A word opened from the dictionary's "Heard in" (`word`, `at`): the
          moment, once more, and the word into review (ROADMAP P10.4). */}
      {focus ? (
        <View testID="video-focus" style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
          <Pill tone="brand">{clock(focus.t)}</Pill>
          <Btn kind="ghost" label="Play it again" onPress={() => { setPlaying(true); jump(focus.t); }} />
          <View style={{ flex: 1 }} />
          {mined[focus.word]
            ? <Muted testID="mined">Added to review</Muted>
            : <Btn testID="mine" label="Add to review" onPress={() => mine(focus)} />}
        </View>
      ) : null}

      {/* The transcript, always (the owner: "the transcript automatically
          shows below"), following the video and with its English unless the
          learner has turned either off. */}
      {!halfScript ? (
        script && script.length
          ? <Transcript fill lines={script} position={pos} onSeek={seekTo} marks={marks} onMark={openMark}
                        en={transcriptEnOf(v.id)} showEn={showEn}
                        onToggleEn={() => { setShowEn(!showEn); setLibraryState({ en: !showEn }); }}
                        onWord={(w) => { if (player.current) player.current.pause(); if (wordsCtx) wordsCtx.open(w); }} />
          : <Muted style={{ marginTop: 8 }}>No transcript for this one.</Muted>
      ) : null}
      </View>
    </Screen>
    </View>
  );
}
