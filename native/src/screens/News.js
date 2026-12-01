/* Immerse → News: today's headlines in Russian, from outlets the Russian state
 * runs and outlets it does not, each row saying which (core/news.js). Read
 * live from each outlet's own feed when the tab is opened; nothing is kept.
 * A headline is `Linked`, so every word is two presses from its entry, which
 * is what makes a news feed a thing to study from. The article, or the video,
 * opens at the outlet. */

import React, { useEffect, useState } from "react";
import { View, Image, Linking, ActivityIndicator } from "react-native";
import { useTheme, radius } from "../theme";
import { Text, Muted, Chip, Pill, Btn, Card } from "../ui";
import { Linked } from "../words";
import { NEWS_SOURCES, NEWS_KINDS, parseFeed, mergeNews, ago } from "@core/news";

const FETCH_MS = 9000;
const FRESH_MS = 10 * 60000;            // a second look inside this is the same list
const SHOWN = 40;

let kept = null;                        // { at, items, failed }

async function fetchFeed(src) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, FETCH_MS);
  try {
    const res = await fetch(src.url, { signal: ctl ? ctl.signal : undefined,
                                       headers: { Accept: "application/rss+xml, application/xml, text/xml, */*" } });
    if (!res.ok) return null;
    return parseFeed(await res.text());
  } catch (e) {
    return null;                        // one outlet down is that outlet missing, not an error
  } finally {
    clearTimeout(timer);
  }
}

export async function loadNews(force) {
  if (!force && kept && Date.now() - kept.at < FRESH_MS) return kept;
  const got = await Promise.all(NEWS_SOURCES.map(fetchFeed));
  const bySource = {};
  let failed = 0;
  NEWS_SOURCES.forEach((s, k) => { if (got[k]) bySource[s.id] = got[k]; else failed++; });
  kept = { at: Date.now(), items: mergeNews(bySource), failed };
  return kept;
}
export function resetNews() { kept = null; }

const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

function NewsRow({ item }) {
  const t = useTheme();
  const open = () => { Linking.openURL(item.link).catch(() => {}); };
  return (
    <Card testID={`news-${item.source}`} style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Text style={{ color: t.ink, fontSize: 13, fontWeight: "700" }}>{item.name}</Text>
        {/* Whose telling this is, on every row. */}
        <Pill testID={`news-kind-${item.kind}`} tone={item.kind === "state" ? "irregular" : "good"}>
          {item.kind === "state" ? "State" : "Independent"}
        </Pill>
        <View style={{ flex: 1 }} />
        <Muted style={{ fontSize: 12 }}>{ago(item.at)}</Muted>
      </View>
      {item.videoId ? (
        <Image source={{ uri: thumb(item.videoId) }} accessibilityIgnoresInvertColors
               style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, marginBottom: 10,
                        backgroundColor: t.surface2 }} resizeMode="cover" />
      ) : null}
      <Linked text={item.title} size={17} />
      {item.summary ? <View style={{ marginTop: 6 }}><Linked text={item.summary} size={14} color={t.ink2} /></View> : null}
      <View style={{ flexDirection: "row", marginTop: 8 }}>
        <Btn kind="link" testID={`news-open-${item.source}`} label={item.videoId ? "Watch" : "Read"} onPress={open} />
      </View>
    </Card>
  );
}

export function News() {
  const t = useTheme();
  const [kind, setKind] = useState("all");
  const [state, setState] = useState(kept ? { ...kept, busy: false } : { items: [], failed: 0, busy: true });
  const load = (force) => {
    setState((s) => ({ ...s, busy: true }));
    loadNews(force).then((got) => setState({ ...got, busy: false }));
  };
  useEffect(() => { load(false); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const shown = state.items.filter((it) => kind === "all" || it.kind === kind).slice(0, SHOWN);
  return (
    <View testID="news">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12, alignItems: "center" }}>
        {NEWS_KINDS.map((k) => (
          <Chip key={k.id} testID={`news-filter-${k.id}`} label={k.name} on={kind === k.id} onPress={() => setKind(k.id)} />
        ))}
        <View style={{ flex: 1 }} />
        {state.busy ? <ActivityIndicator color={t.brand} />
          : <Btn kind="link" testID="news-refresh" label="Refresh" onPress={() => load(true)} />}
      </View>
      {!state.busy && !state.items.length ? (
        <Muted testID="news-empty" style={{ textAlign: "center", marginTop: 24 }}>No connection</Muted>
      ) : null}
      {shown.map((it) => <NewsRow key={`${it.source}:${it.link}`} item={it} />)}
    </View>
  );
}
