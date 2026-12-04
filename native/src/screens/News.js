/* Immerse → News: today's headlines in Russian, from outlets the Russian state
 * runs and outlets it does not, each row saying which (core/news.js). Read
 * live from each outlet's own feed when the tab is opened; nothing is kept.
 * A headline is `Linked`, so every word is two presses from its entry, which
 * is what makes a news feed a thing to study from. The article, or the video,
 * opens at the outlet. */

import React, { useEffect, useRef, useState } from "react";
import { View, Image, ActivityIndicator, AppState } from "react-native";
import { useTheme, radius, look } from "../theme";
import { Text, Muted, Pill, Btn, Card, Dropdown, Lift } from "../ui";
import { Linked } from "../words";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { NEWS_SOURCES, NEWS_KINDS, NEWS_TYPES, NEWS_REFRESH_MS, TOP_STORIES, parseFeed, mergeNews, when,
         topStories } from "@core/news";
import { translateLines, config } from "../lib/feedback";
import { fetchArticle } from "./Article";

const FETCH_MS = 9000;
const FRESH_MS = 2 * 60000;             // a second look inside this is the same list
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

/* The videos the dl host has a transcript for; none, when it cannot be asked. */
async function transcriptIds() {
  try {
    const res = await fetch("https://bridges-dl.bridges-feedback.workers.dev/news/index.json");
    const ids = res.ok ? await res.json() : [];
    return new Set(Array.isArray(ids) ? ids : []);
  } catch (e) {
    return new Set();
  }
}

export async function loadNews(force) {
  if (!force && kept && Date.now() - kept.at < FRESH_MS) return kept;
  const [scripted, ...got] = await Promise.all([transcriptIds()].concat(NEWS_SOURCES.map(fetchFeed)));
  const bySource = {};
  let failed = 0;
  NEWS_SOURCES.forEach((s, k) => { if (got[k]) bySource[s.id] = got[k]; else failed++; });
  // A video with a transcript made for it (tools/build_news.py) says so.
  const items = mergeNews(bySource).map((it) => (it.videoId && scripted.has(it.videoId) ? { ...it, script: true } : it));
  kept = { at: Date.now(), items, failed };
  return kept;
}
export function resetNews() { kept = null; topKept = null; english = null; asking.clear(); }

/* **Headlines in English** (the owner, 2026-12-01: "super confusing for an
   English speaker learning the language… article titles… can be in English").
   Asked of the Worker a dozen at a time, the rows on screen first, and kept on
   the phone by headline so a headline is paid for once. A request is one unit
   of the translation counter, so a load asks for EN_BATCHES at most; a
   headline still without English shows its Russian alone. */
const EN_KEY = "rb.news.en";
const EN_KEPT = 400;
const EN_BATCH = 12;
const EN_BATCHES = 2;
let english = null;                     // Map: headline → English
async function englishCache() {
  if (english) return english;
  english = new Map();
  try {
    const raw = await AsyncStorage.getItem(EN_KEY);
    for (const [k, v] of JSON.parse(raw || "[]")) english.set(k, v);
  } catch (e) { /* unreadable: start empty */ }
  return english;
}
/* Headlines being asked about right now. The list redraws while a request is
   out (the feeds answer a second or two after the kept copy is shown), and a
   second request for the same headlines paid twice and showed nothing until
   both were back: on a phone the English simply did not appear (the emulator
   walk, 2026-12-02). A headline is asked for once; whoever is drawing when the
   answer lands is told (`onBatch`), after every batch, not after the last. */
const asking = new Set();
export async function englishFor(items, onBatch) {
  const cache = await englishCache();
  if (onBatch) onBatch(cache);                       // what the phone already holds, at once
  if (!config()) return cache;
  const want = [...new Set(items.map((it) => it.title))].filter((title) => !cache.has(title) && !asking.has(title));
  for (let b = 0; b < EN_BATCHES && b * EN_BATCH < want.length; b++) {
    const lines = want.slice(b * EN_BATCH, (b + 1) * EN_BATCH);
    lines.forEach((title) => asking.add(title));
    let r = null;
    // eslint-disable-next-line no-await-in-loop
    try { r = await translateLines(lines); } finally { lines.forEach((title) => asking.delete(title)); }
    if (!r || !r.ok || !Array.isArray(r.en) || r.en.length !== lines.length) break;
    lines.forEach((title, k) => cache.set(title, r.en[k]));
    if (onBatch) onBatch(cache);
  }
  const keep = [...cache.entries()].slice(-EN_KEPT);
  AsyncStorage.setItem(EN_KEY, JSON.stringify(keep)).catch(() => {});
  return cache;
}

const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/* **Top stories, whole** (the owner, 2026-12-03: "we only have partial
   transcripts. I would rather embed entire articles in the app temporarily.
   Maybe the 3-5 biggest stories of the day from varied outlets"). The
   biggest are picked across outlets (core/news.js topStories) and each is
   read off its page before it is shown, so a story on this list opens whole:
   one that gives up fewer than STORY_MIN paragraphs is passed over for the
   next. Held for the sitting, like the list. */
const STORY_MIN = 5;
const CANDIDATES = 10;
let topKept = null;                      // { key, stories }
export async function loadTop(items) {
  const candidates = topStories(items, CANDIDATES);
  const key = candidates.map((it) => it.link).join("|");
  if (topKept && topKept.key === key) return topKept.stories;
  const read = await Promise.all(candidates.map((it) => fetchArticle(it.link).catch(() => null)));
  const stories = [];
  const from = new Map();
  // Varied outlets: one each first, a second from an outlet only after that.
  for (const cap of [1, 2]) {
    candidates.forEach((it, k) => {
      const got = read[k];
      if (stories.length >= TOP_STORIES || !got || got.paragraphs.length < STORY_MIN) return;
      if (stories.some((s) => s.link === it.link) || (from.get(it.source) || 0) >= cap) return;
      from.set(it.source, (from.get(it.source) || 0) + 1);
      const words = got.paragraphs.join(" ").split(/\s+/).length;
      stories.push({ ...it, minutes: Math.max(1, Math.round(words / READ_WPM)) });
    });
  }
  topKept = { key, stories };
  return stories;
}
// A learner's reading pace in Russian, for "N min read".
const READ_WPM = 90;

function StoryCard({ item, en, navigation, k }) {
  const t = useTheme();
  return (
    <Lift testID={`news-top-${k}`} r={radius.xl} fill={t.surface} edge={t.surface} label={item.title}
          onPress={() => navigation && navigation.navigate("Article", { item: { ...item, en } })} style={{ marginBottom: 10 }}>
      <View style={{ padding: 16, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: item.kind === "state" ? t.warn : t.good }} />
          <Text style={{ color: t.ink2, fontSize: 12, fontWeight: "600" }}>
            {item.name + " · " + (item.kind === "state" ? "State" : "Independent")}
          </Text>
          <View style={{ flex: 1 }} />
          <Muted style={{ fontSize: 12 }}>{`${item.minutes} min read`}</Muted>
        </View>
        <Text style={{ color: t.ink, fontSize: 18, lineHeight: 24, fontWeight: "700" }}>{item.title}</Text>
        {en ? <Muted testID={`news-top-en-${k}`} style={{ lineHeight: 19 }}>{en}</Muted> : null}
        {item.also && item.also.length ? (
          <Text style={{ color: t.brandInk, fontSize: 12, fontWeight: "600" }} numberOfLines={1}>
            {`Also ${item.also.slice(0, 3).join(", ")}`}
          </Text>
        ) : null}
      </View>
    </Lift>
  );
}

/* A row opens in the app: an article in the reader (Article.js), a video in
   the player (NewsVideo.js). The outlet's own page is one press from either. */
function NewsRow({ item, en, navigation }) {
  const t = useTheme();
  const open = () => { if (navigation) navigation.navigate(item.videoId ? "NewsVideo" : "Article", { item: { ...item, en } }); };
  /* Night: the row is the control and the headline is plain type. Every word
     underlined, a summary under it and a Read link under that made a list of
     headlines read as a wall; the words are links in the reader, one press on. */
  if (look.bare) {
    return (
      <Lift testID={`news-${item.source}`} r={radius.lg} fill={t.surface} edge={t.surface}
            label={item.title} onPress={open} style={{ marginBottom: 10 }}>
        <View testID={`news-open-${item.source}`} style={{ padding: 16 }}>
          {item.videoId ? (
            <Image source={{ uri: thumb(item.videoId) }} accessibilityIgnoresInvertColors
                   style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, marginBottom: 12,
                            backgroundColor: t.surface2 }} resizeMode="cover" />
          ) : null}
          <Text style={{ color: t.ink, fontSize: 17, lineHeight: 24, fontWeight: "600" }}>{item.title}</Text>
          {en ? <Muted testID={`news-en-${item.source}`} style={{ marginTop: 4 }}>{en}</Muted> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 }}>
            <View testID={`news-kind-${item.kind}`}
                  style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: item.kind === "state" ? t.warn : t.good }} />
            <Text style={{ color: t.ink2, fontSize: 12, fontWeight: "600" }}>
              {item.name + " · " + (item.kind === "state" ? "State" : "Independent")}
            </Text>
            {item.topic ? <Muted testID="news-topic" style={{ fontSize: 12 }}>{item.topic}</Muted> : null}
            {item.script ? <Pill testID="news-script" tone="brand">Transcript</Pill> : null}
            <View style={{ flex: 1 }} />
            <Muted style={{ fontSize: 12 }}>{when(item.at)}</Muted>
          </View>
        </View>
      </Lift>
    );
  }
  return (
    <Card testID={`news-${item.source}`} style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Text style={{ color: t.ink, fontSize: 13, fontWeight: "700" }}>{item.name}</Text>
        {/* Whose telling this is, on every row. */}
        <Pill testID={`news-kind-${item.kind}`} tone={item.kind === "state" ? "irregular" : "good"}>
          {item.kind === "state" ? "State" : "Independent"}
        </Pill>
        {item.topic ? <Pill testID="news-topic">{item.topic}</Pill> : null}
        {item.script ? <Pill testID="news-script" tone="brand">Transcript</Pill> : null}
        <View style={{ flex: 1 }} />
        <Muted style={{ fontSize: 12 }}>{when(item.at)}</Muted>
      </View>
      {item.videoId ? (
        <Image source={{ uri: thumb(item.videoId) }} accessibilityIgnoresInvertColors
               style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, marginBottom: 10,
                        backgroundColor: t.surface2 }} resizeMode="cover" />
      ) : null}
      <Linked text={item.title} size={17} />
      {/* What it says, for finding your way: the Russian above is the thing to read. */}
      {en ? <Muted testID={`news-en-${item.source}`} style={{ marginTop: 4 }}>{en}</Muted> : null}
      {item.summary ? <View style={{ marginTop: 6 }}><Linked text={item.summary} size={14} color={t.ink2} /></View> : null}
      <View style={{ flexDirection: "row", marginTop: 8 }}>
        <Btn kind="link" testID={`news-open-${item.source}`} label={item.videoId ? "Watch" : "Read"} onPress={open} />
      </View>
    </Card>
  );
}

export function News({ navigation }) {
  const t = useTheme();
  const [kind, setKind] = useState("all");
  // Articles first: a news video's transcript is made only for the newest few.
  const [type, setType] = useState("article");
  const [top, setTop] = useState(() => (topKept ? topKept.stories : []));
  const [state, setState] = useState(kept ? { ...kept, busy: false } : { items: [], failed: 0, busy: true });
  const load = (force) => {
    setState((s) => ({ ...s, busy: true }));
    loadNews(force).then((got) => setState({ ...got, busy: false }));
  };
  /* The list keeps itself current (the owner, 2026-12-01: "continuously source
     from the Internet so it's pulling new stuff regularly"): read on opening,
     again every NEWS_REFRESH_MS while the tab is up, and on coming back to
     the app. A read inside FRESH_MS of the last is the same list. */
  useEffect(() => {
    load(false);
    const timer = setInterval(() => load(true), NEWS_REFRESH_MS);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") load(false); });
    return () => { clearInterval(timer); if (sub && sub.remove) sub.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* Articles are the top stories and nothing else: each is read whole before
     it is listed, so none sends the learner out of the app (the owner,
     2026-12-03: "I only want articles that can be fully in the app"). The
     list below is for videos, which all play here. */
  const articles = type === "article";
  const [looked, setLooked] = useState(() => !!topKept);
  const shown = articles ? [] : state.items
    .filter((it) => !!it.videoId && (kind === "all" || it.kind === kind))
    .slice(0, SHOWN);
  const itemsKey = state.items.map((it) => it.link).join("|");
  useEffect(() => {
    if (!state.items.length) return undefined;
    let alive = true;
    loadTop(state.items).then((stories) => { if (alive) { setTop(stories); setLooked(true); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);
  const [en, setEn] = useState({});
  const asked = (articles ? top : []).concat(shown);
  const shownKey = asked.map((it) => it.title).join("|");
  /* An answer is for whatever is on screen when it lands, not for the list
     that asked: a redraw in between must not throw it away. */
  const shownNow = useRef(asked);
  shownNow.current = asked;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  useEffect(() => {
    if (!asked.length) return;
    const show = (cache) => {
      if (mounted.current) setEn(Object.fromEntries(shownNow.current.map((it) => [it.title, cache.get(it.title)])));
    };
    englishFor(asked, show).then(show);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);
  return (
    <View testID="news">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12, alignItems: "center" }}>
        <Dropdown testID="news-type" optionPrefix="news-type-" title="Show" label="Show"
                  value={type} options={NEWS_TYPES} onPick={setType} />
        {articles ? null : (
          <Dropdown testID="news-kind" optionPrefix="news-filter-" title="From" label="From"
                    value={kind} options={NEWS_KINDS} onPick={setKind} />
        )}
        <View style={{ flex: 1 }} />
        {state.busy ? <ActivityIndicator color={t.brand} />
          : <Btn kind="link" testID="news-refresh" label="Refresh" onPress={() => load(true)} />}
      </View>
      {!state.busy && !state.items.length ? (
        <Muted testID="news-empty" style={{ textAlign: "center", marginTop: 24 }}>No connection</Muted>
      ) : articles && state.items.length ? (
        top.length ? (
          <View testID="news-top">
            {top.map((it, k) => <StoryCard key={it.link} k={k} item={it} en={en[it.title]} navigation={navigation} />)}
          </View>
        ) : looked ? (
          <Muted testID="news-top-none" style={{ textAlign: "center", marginTop: 24 }}>No big stories readable here yet</Muted>
        ) : (
          <View testID="news-top-loading" style={{ alignItems: "center", gap: 10, marginTop: 24 }}>
            <ActivityIndicator color={t.brand} />
            <Muted>Reading today's top stories</Muted>
          </View>
        )
      ) : null}
      {shown.map((it) => <NewsRow key={`${it.source}:${it.link}`} item={it} en={en[it.title]} navigation={navigation} />)}
    </View>
  );
}
