/* A news article, read in the app (the owner, 2026-12-01: "written pieces also
 * need a translation option and a narration option with the scrolling
 * highlight like we have").
 *
 * The page is fetched by the phone from the outlet and its prose lifted out
 * (core/news.js extractArticle), the way a browser's reader view does; it is
 * held in memory for the sitting and nowhere else. It is laid out a sentence
 * to a line, like a video's transcript:
 *
 *   - every word is a link (two presses to its entry);
 *   - **Listen** reads it aloud a sentence at a time in the phone's Russian
 *     voice, the sentence being read tinted and kept in view. A tap on a
 *     sentence's number starts from there;
 *   - **EN** puts English under each sentence, asked of the Worker a screenful
 *     at a time as the reading gets there (lib/feedback.js translateLines),
 *     and marked as a machine's.
 *
 * A page that will not give up its text (a paywall, a page built by script)
 * shows the feed's summary and the way to the outlet. */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, ScrollView, Linking, ActivityIndicator, Pressable } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { useTheme, space, radius, type as T } from "../theme";
import { Text, Muted, Btn, Pill } from "../ui";
import { Linked } from "../words";
import { speakLine, stop } from "../audio";
import { translateLines, config, isCap, capNotice } from "../lib/feedback";
import { extractArticle, sentencesOf, ARTICLE_MIN } from "@core/news";

const FETCH_MS = 12000;
const BATCH = 10;                         // sentences a translation request
// A phone's browser, so an outlet serves the page a phone gets.
const UA = "Mozilla/5.0 (Linux; Android 14) Chrome/124.0 Mobile Safari/537.36";

/* Articles already read off their pages, by link: the News screen fetches the
   day's top stories ahead (News.js) so they open whole at once. */
export const articleCache = new Map();
export async function fetchArticle(url) {
  if (articleCache.has(url)) return articleCache.get(url);
  const got = await readArticle(url);
  if (got && got.paragraphs.length >= ARTICLE_MIN) articleCache.set(url, got);
  return got;
}
async function readArticle(url) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, FETCH_MS);
  try {
    const res = await fetch(url, { signal: ctl ? ctl.signal : undefined, headers: { "User-Agent": UA, Accept: "text/html" } });
    if (!res.ok) return null;
    return extractArticle(await res.text());
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function Article({ route, navigation }) {
  const t = useTheme();
  const insets = React.useContext(SafeAreaInsetsContext) || { bottom: 0 };
  const item = (route && route.params && route.params.item) || {};
  const [state, setState] = useState(() => (articleCache.has(item.link)
    ? { busy: false, paragraphs: articleCache.get(item.link).paragraphs } : { busy: true, paragraphs: [] }));
  const [at, setAt] = useState(-1);                 // the sentence being read
  const [reading, setReading] = useState(false);
  const [showEn, setShowEn] = useState(false);
  const [en, setEn] = useState({});                 // sentence index → English
  const [enNote, setEnNote] = useState("");
  const [voiceNote, setVoiceNote] = useState(false);
  const run = useRef(0);
  const ys = useRef({});
  const scroller = useRef(null);
  const asked = useRef(new Set());

  useEffect(() => {
    let alive = true;
    if (!articleCache.has(item.link)) fetchArticle(item.link).then((got) => {
      if (alive) setState({ busy: false, paragraphs: got ? got.paragraphs : [] });
    });
    return () => { alive = false; run.current++; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* The article as lines: each sentence, and whether it opens a paragraph.
     Unread, it is the feed's own summary, so there is still something to read. */
  const lines = useMemo(() => {
    const paras = state.paragraphs.length >= ARTICLE_MIN ? state.paragraphs : (item.summary ? [item.summary] : []);
    const out = [];
    paras.forEach((p) => sentencesOf(p).forEach((s, k) => out.push({ text: s, opens: k === 0 })));
    return out;
  }, [state.paragraphs, item.summary]);
  const unread = !state.busy && state.paragraphs.length < ARTICLE_MIN;

  // English for the screenful around `from`, once.
  const translate = async (from) => {
    if (!config()) { setEnNote("No translation in this build"); return; }
    const want = [];
    for (let k = from; k < lines.length && want.length < BATCH; k++) if (!asked.current.has(k)) want.push(k);
    if (!want.length) return;
    want.forEach((k) => asked.current.add(k));
    const r = await translateLines(want.map((k) => lines[k].text));
    if (r && r.ok && Array.isArray(r.en) && r.en.length === want.length) {
      setEn((was) => { const next = { ...was }; want.forEach((k, j) => { next[k] = r.en[j]; }); return next; });
      setEnNote("");
    } else {
      want.forEach((k) => asked.current.delete(k));
      setEnNote(isCap(r) ? capNotice(r) : "No translation right now");
    }
  };
  useEffect(() => { if (showEn && lines.length) translate(Math.max(0, at)); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showEn, lines.length, Math.floor(Math.max(0, at) / BATCH)]);

  const show = (k) => {
    setAt(k);
    const y = ys.current[k];
    if (scroller.current && typeof y === "number") scroller.current.scrollTo({ y: Math.max(0, y - 140), animated: true });
  };
  const read = async (from) => {
    const mine = ++run.current;
    stop();
    setReading(true);
    for (let k = Math.max(0, from); k < lines.length; k++) {
      if (run.current !== mine) return;
      show(k);
      // eslint-disable-next-line no-await-in-loop
      const said = await speakLine(lines[k].text);
      // A phone with no Russian voice answers at once: say so, do not race on.
      if (said === false && run.current === mine) { setReading(false); setVoiceNote(true); return; }
    }
    if (run.current === mine) { setReading(false); setAt(-1); }
  };
  const pause = () => { run.current++; stop(); setReading(false); };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView ref={scroller} testID="article-body"
                  contentContainerStyle={{ padding: space.pad, paddingBottom: 24 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <Text style={{ color: t.ink, fontSize: 13, fontWeight: "700" }}>{item.name}</Text>
          <Pill tone={item.kind === "state" ? "irregular" : "good"}>{item.kind === "state" ? "State" : "Independent"}</Pill>
        </View>
        <Linked text={item.title || ""} size={T.title} />
        {item.en ? <Muted testID="article-title-en" style={{ marginTop: 6 }}>{item.en}</Muted> : null}
        {state.busy ? <ActivityIndicator testID="article-loading" color={t.brand} style={{ marginTop: 24 }} /> : null}
        {unread ? <Muted testID="article-unread" style={{ marginTop: 14 }}>The full text opens at the outlet</Muted> : null}
        <View style={{ marginTop: 14 }}>
          {lines.map((l, k) => (
            <View key={k} testID={`article-line-${k}`}
                  onLayout={(e) => { ys.current[k] = e.nativeEvent.layout.y + 60; }}
                  style={{ flexDirection: "row", gap: 8, marginTop: l.opens && k > 0 ? 14 : 2,
                           paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.sm,
                           backgroundColor: k === at ? t.brandBg : "transparent" }}>
              {/* From here: the one control on a line that is not a word. */}
              <Pressable testID={`article-from-${k}`} accessibilityRole="button" accessibilityLabel="Read from here"
                         hitSlop={10} onPress={() => read(k)} style={{ width: 22, paddingTop: 3 }}>
                <Muted style={{ fontSize: 11 }}>{k + 1}</Muted>
              </Pressable>
              <View style={{ flex: 1 }}>
                <Linked text={l.text} size={17} />
                {showEn && en[k] ? <Muted testID={`article-en-${k}`} style={{ marginTop: 3 }}>{en[k]}</Muted> : null}
              </View>
            </View>
          ))}
        </View>
        {voiceNote ? <Muted testID="article-no-voice" style={{ marginTop: 12 }}>No Russian voice on this phone</Muted> : null}
        {showEn && lines.length ? (
          <Muted testID="article-en-note" style={{ marginTop: 12, fontSize: 12 }}>{enNote || "Machine translation"}</Muted>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: space.pad, paddingTop: 8,
                     paddingBottom: 10 + (insets.bottom || 0), borderTopWidth: 1, borderTopColor: t.lineSoft,
                     backgroundColor: t.bg }}>
        <Btn testID="article-listen" kind="pri" label={reading ? "Pause" : "Listen"} style={{ flex: 1, minWidth: 0 }}
             disabled={!lines.length} onPress={() => (reading ? pause() : read(Math.max(0, at)))} />
        <Btn testID="article-en" kind="plain" label={showEn ? "RU" : "EN"} disabled={!lines.length}
             style={{ flex: 1, minWidth: 0 }} onPress={() => setShowEn(!showEn)} />
        <Btn testID="article-open" kind="plain" label="Source" style={{ flex: 1, minWidth: 0 }}
             onPress={() => { Linking.openURL(item.link).catch(() => {}); }} />
      </View>
    </View>
  );
}
