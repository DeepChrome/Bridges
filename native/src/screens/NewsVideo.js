/* A news video, played in the app's own player (the owner, 2026-12-01: "the
 * framework to be very similar to the other videos where there's a live
 * translation at the bottom that tracks").
 *
 * A library video has a transcript of ours, built ahead of time. A video
 * published an hour ago has none, so what tracks here is YouTube's own
 * captions inside the picture: the Russian as spoken, or YouTube's English
 * translation of it, switched by one key under the picture. The picture, its
 * taps, the bar and the speed are the library player's own pieces (Video.js). */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Linking } from "react-native";
import { useTheme, space, radius, type as T } from "../theme";
import { Text, Muted, Btn, Pill, SegmentTabs } from "../ui";
import { Linked } from "../words";
import { useSession } from "../session";
import { YouTube } from "../youtube";
import { VideoOverlay, VideoBar, VideoSettings } from "./Video";
import { skipMsOf } from "../video";
import { stop } from "../audio";

export const CAPTION_CHOICES = [{ id: "ru", name: "Русский" }, { id: "en", name: "English" }, { id: "off", name: "Off" }];

export function NewsVideo({ route }) {
  const t = useTheme();
  const { st } = useSession();
  const item = (route && route.params && route.params.item) || {};
  const player = useRef(null);
  const ticks = useRef(new Set());
  const [cc, setCc] = useState("ru");
  const [rate, setRate] = useState(1);
  const [cog, setCog] = useState(false);
  const at = useRef(0);
  // The app's own sound gives way to the video's.
  useEffect(() => { stop(); }, []);
  const onTick = useCallback((f) => { ticks.current.add(f); return () => ticks.current.delete(f); }, []);
  const pick = (id) => {
    setCc(id);
    if (!player.current) return;
    if (id === "off") { player.current.captions(false); return; }
    player.current.captionLang(id);
    player.current.captions(true);
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, padding: space.pad }}>
      <View style={{ aspectRatio: 16 / 9, borderRadius: radius.md, overflow: "hidden", backgroundColor: "#000" }}>
        <YouTube ref={player} videoId={item.videoId} captions
                 onTime={(ms, len) => { at.current = ms; for (const f of ticks.current) f(ms, len); }}
                 onRate={setRate}
                 onReady={() => {
                   if (!player.current) return;
                   player.current.watch(true);
                   player.current.seek(0, 0);
                 }} />
        <VideoOverlay player={player} skipMs={skipMsOf(st)} />
      </View>
      <VideoBar player={player} onTick={onTick} onCog={() => setCog(true)} />
      <View style={{ marginTop: 8 }}>
        <SegmentTabs testID="news-cc" options={CAPTION_CHOICES} value={cc} onPick={pick} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, marginBottom: 8 }}>
        <Text style={{ color: t.ink, fontSize: 13, fontWeight: "700" }}>{item.name}</Text>
        <Pill tone={item.kind === "state" ? "irregular" : "good"}>{item.kind === "state" ? "State" : "Independent"}</Pill>
      </View>
      <Linked text={item.title || ""} size={T.head} />
      {cc === "en" ? <Muted style={{ marginTop: 10, fontSize: 12 }}>YouTube's machine translation</Muted> : null}
      <View style={{ flexDirection: "row", marginTop: 12 }}>
        <Btn kind="link" testID="news-video-youtube" label="YouTube"
             onPress={() => { Linking.openURL(item.link).catch(() => {}); }} />
      </View>
      {cog ? <VideoSettings videoId={item.videoId} at={at.current} captions={cc !== "off"}
                            onCaptions={(on) => pick(on ? "ru" : "off")} onClose={() => setCog(false)}
                            player={player} rate={rate} onRate={setRate}
                            onRestart={() => { if (player.current) player.current.seek(0, 0); }} /> : null}
    </View>
  );
}
