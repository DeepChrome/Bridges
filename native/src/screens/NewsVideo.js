/* A news video, played in the app's own player (the owner, 2026-12-01: "the
 * framework to be very similar to the other videos where there's a live
 * translation at the bottom that tracks… scrollable English live translation").
 *
 * A library video's transcript ships in the app. A news video is hours old, so
 * its transcript is made on a schedule (tools/build_news.py: the captions cut
 * into lines as a library video's are, each line read into English) and served
 * from the dl host. Where one has been made, the screen is the library
 * player's: the picture, and under it the transcript that follows the sound,
 * every word a link, the English under each line.
 *
 * A video too new to have one yet falls back to YouTube's own captions inside
 * the picture, in Russian or in YouTube's English translation of them. */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useTheme, space, radius, type as T } from "../theme";
import { Text, Muted, Pill, SegmentTabs } from "../ui";
import { Linked, useWords } from "../words";
import { useSession } from "../session";
import { YouTube } from "../youtube";
import { Transcript } from "../transcript";
import { VideoOverlay, VideoBar, VideoSettings } from "./Video";
import { skipMsOf } from "../video";
import { stop } from "../audio";
import { useRemote, useKeepPlaying } from "../remote";

export const CAPTION_CHOICES = [{ id: "ru", name: "Русский" }, { id: "en", name: "English" }, { id: "off", name: "Off" }];
export const NEWS_HOST = "https://bridges-dl.bridges-feedback.workers.dev";
const FETCH_MS = 8000;

/* The transcript made for this video, or null: { lines, en }. */
export async function newsTranscript(videoId) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, FETCH_MS);
  try {
    const res = await fetch(`${NEWS_HOST}/news/${videoId}.json`, { signal: ctl ? ctl.signal : undefined });
    if (!res.ok) return null;
    const got = await res.json();
    return got && Array.isArray(got.lines) && got.lines.length ? { lines: got.lines, en: Array.isArray(got.en) ? got.en : null } : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function NewsVideo({ route }) {
  const t = useTheme();
  const { st } = useSession();
  const words = useWords();
  const item = (route && route.params && route.params.item) || {};
  const player = useRef(null);
  const ticks = useRef(new Set());
  const [script, setScript] = useState(undefined);      // undefined: asking; null: none
  const [cc, setCc] = useState("ru");
  const [rate, setRate] = useState(1);
  const [cog, setCog] = useState(false);
  const [pos, setPos] = useState(0);
  const [showEn, setShowEn] = useState(true);
  const at = useRef(0);
  // The app's own sound gives way to the video's.
  useEffect(() => { stop(); }, []);
  const pick = (id) => {
    setCc(id);
    if (!player.current) return;
    if (id === "off") { player.current.captions(false); return; }
    player.current.captionLang(id);
    player.current.captions(true);
  };
  useEffect(() => {
    let alive = true;
    newsTranscript(item.videoId).then((got) => {
      if (!alive) return;
      setScript(got);
      // With a transcript under the picture, the picture needs no captions of its own.
      if (got) { setCc("off"); if (player.current) player.current.captions(false); }
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.videoId]);
  const onTick = useCallback((f) => { ticks.current.add(f); return () => ticks.current.delete(f); }, []);
  // A headset's keys and the lock screen reach it, and it plays on with the
  // screen off, as a library video does (remote.js).
  useRemote(!!item.videoId, item.title || "", true, {
    toggle: () => { if (player.current) player.current.toggle(); },
    pause: () => { if (player.current) player.current.pause(); },
    forward: () => { if (player.current) player.current.skip(skipMsOf(st), 0, 0); },
    back: () => { if (player.current) player.current.skip(-skipMsOf(st), 0, 0); },
  });
  useKeepPlaying(!!item.videoId, item.title || "");
  const state = (kind) => (kind === "state" ? "State" : "Independent");
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, padding: space.pad, paddingBottom: 0 }}>
      <View style={{ aspectRatio: 16 / 9, borderRadius: radius.md, overflow: "hidden", backgroundColor: "#000" }}>
        <YouTube ref={player} videoId={item.videoId} captions
                 onTime={(ms, len) => { at.current = ms; setPos(ms); for (const f of ticks.current) f(ms, len); }}
                 onRate={setRate}
                 onReady={() => {
                   if (!player.current) return;
                   player.current.watch(true);
                   if (script) player.current.captions(false);
                   player.current.seek(0, 0);
                 }} />
        <VideoOverlay player={player} skipMs={skipMsOf(st)} />
      </View>
      <VideoBar player={player} onTick={onTick} onCog={() => setCog(true)} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, marginBottom: 6 }}>
        <Text style={{ color: t.ink, fontSize: 13, fontWeight: "700" }}>{item.name}</Text>
        {/* A Pick opened here (Immerse.js pickTarget) is nobody's news: no State or Independent. */}
        {item.kind ? <Pill tone={item.kind === "state" ? "irregular" : "good"}>{state(item.kind)}</Pill> : null}
      </View>
      {script ? (
        <>
          {item.en ? <Muted testID="news-video-en" numberOfLines={2} style={{ marginBottom: 4 }}>{item.en}</Muted> : null}
          <View testID="news-transcript" style={{ flex: 1 }}>
            <Transcript fill lines={script.lines} position={pos} en={script.en} showEn={showEn}
                        onToggleEn={() => setShowEn(!showEn)}
                        onSeek={(ms) => { if (player.current) player.current.seek(ms, 0); }}
                        onWord={(w) => { if (player.current) player.current.pause(); if (words) words.open(w); }} />
          </View>
        </>
      ) : (
        <>
          <Linked text={item.title || ""} size={T.head} />
          {item.en ? <Muted testID="news-video-en" style={{ marginTop: 4 }}>{item.en}</Muted> : null}
          {/* No transcript of ours yet: YouTube's own captions, in the picture. */}
          {script === null ? (
            <View style={{ marginTop: 14 }}>
              <SegmentTabs testID="news-cc" options={CAPTION_CHOICES} value={cc} onPick={pick} />
              <Muted testID="news-no-transcript" style={{ marginTop: 10, fontSize: 12 }}>Captions are YouTube's own</Muted>
            </View>
          ) : null}
        </>
      )}
      {cog ? <VideoSettings videoId={item.videoId} at={at.current} captions={cc !== "off"}
                            onCaptions={(on) => pick(on ? "ru" : "off")} onClose={() => setCog(false)}
                            player={player} rate={rate} onRate={setRate}
                            onRestart={() => { if (player.current) player.current.seek(0, 0); }} /> : null}
    </View>
  );
}
