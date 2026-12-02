/* Drive mode (core/drive.js): hands-free audio lessons, chosen like podcast
 * episodes (the owner, 2026-10-15: *"'episodes' which are blocks of
 * associated words… earlier blocks simpler and later blocks more complex…
 * select it like a podcast or playlist"*).
 *
 *   - **Sentences** is the tab the list opens on (2026-11-30): drives that
 *     work towards a few sentences a unit's video, or a part of the film,
 *     really says (core/drive.js sentenceDrive). Each ends on "Watch the
 *     video"; the next part of the same video follows by itself.
 *   - **The word episodes** (the Words tab) are the course itself, chapter by chapter, cut into
 *     runs of its named word groups (`buildEpisodes`): the list is the
 *     chapters, each with its episodes and, once some of its words have been
 *     studied, those words as a playlist of their own (the owner, 2026-11-10:
 *     *"synch it with the chapters… organized by words learned in specific
 *     chapters"*). Each group: its name, its words prompted with a pause to
 *     say the Russian, recalled, the group once more, a sentence that uses it.
 *     Nothing is locked: a podcast can be played in any order.
 *   - **Two playlists of your own** stay above them (the owner: *"you can
 *     still maintain those options though like studied words and troubled
 *     words"*): the groups you have studied, weakest first, and your trouble
 *     words in their groups.
 *   - Press play, lock the phone; the next episode follows if the option is on.
 *
 * **Spoken commands and big keys** (the owner, 2026-11-10). The phone listens
 * for English during every pause — the only moment nothing is playing, since
 * a microphone open under a speaker hears the speaker (§30h′) — and acts on
 * the first partial that is a command (core/drive.js COMMANDS): repeat (the
 * item over and over), continue (back to the lesson, repeat off), back, next,
 * pause, play, again (once more, then on), conjugate / forms (the word's
 * tables, one cell at a time, `focusScript`), or a tense or a case to drill
 * just that. The same controls are keys big enough for a phone in a car
 * mount. The recogniser needs the screen on: Android gives no microphone to
 * an app in the background, so a locked phone keeps the lock screen's
 * play/pause and nothing else.
 *
 * **Sleep** stops the drive after a chosen number of minutes, checked between
 * segments, so it works with the screen locked.
 *
 * What it plays is what has a bought clip (§30bq: one voice); the English is
 * the phone's English voice. Nothing is graded (§30z).
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Pressable, AppState, Animated } from "react-native";
import Svg, { Path, Line } from "react-native-svg";
import { useSession } from "../session";
import { useTheme, type as T, radius, look } from "../theme";
import { Screen, Text, Muted, Btn, Sheet, SectionLabel, List,
         ToggleRow, Row, RowText, Thumb, Lift, Bubble, MicNote, OptionRow, SegmentTabs } from "../ui";
import { useHeaderOptions } from "../headermenu";
import { L, IX, SPEECH, STAGES, rankOf, videoLines, isLowPriority, routePosition, DRIVE_SKIP } from "../data";
import { Linked, useWords } from "../words";
import { FILMS, partsOf } from "../films";
import { troubleWords } from "../studycards";
import { say, speakLine, stop, whenIdle, hasRealAudio, warmClips, cue, startCarrier, pauseCarrier,
         resumeCarrier, stopCarrier, waitMs } from "../audio";
import { useRecognizer, LANG, LANG_EN } from "../speech";
import { compare } from "@core/compare";
import { sayPassed, closestTranscript } from "@core/speech";
import { useRemote } from "../remote";
import { driveScript, sentenceDrive, sentenceParts, digestible, DAILY, DRIVE_FRESH_DAYS, DRIVE_HEARD_KEPT, driveLength, drivePrefs, buildEpisodes, focusScript, focusTables,
         focusTableName, parseCommand, COMMANDS, FOCUS, COMMAND_WORDS, SLEEP_MINUTES,
         DRIVE_OPTIONS, DRIVE_RATES, REVIEW_GROUPS, VIDEO_SENTENCES, FEEDBACK_TRIES } from "@core/drive";
import { cardFor, familiarity } from "@core/scheduler";
import { firstSense, fold, today } from "@core/util";

const SILENCE = require("../../assets/silence.mp3");
const SENTENCES_PER_GROUP = 2;
const CYRILLIC = /[А-Яа-яЁё́-]+/g;
/* A word still being said when a pause ends gets this long to finish. */
const TAIL_MS = 700;
/* Between one listen and the next while paused: the end of one attempt and
   the start of the next must not be the same moment to the audio session. */
const RELISTEN_MS = 400;
const HEARD_MS = 2500;
/* Feedback listens in Russian and follows English, so a command is heard too. */
const HEARS_ANSWER = { lang: LANG, langs: [LANG, LANG_EN] };
const ANSWER_MAX_MS = 16000;              // one attempt, at the very most
const CUE_MS = 700;                       // the right-answer cue, before the answer is said

const wordOf = (i) => (L[i] ? L[i].w || L[i].b : "");
const itemOf = (i) => ({ ru: wordOf(i), en: firstSense(L[i]), kind: "word", b: L[i].b, i, rank: i });

/* The sentences of a unit's pool that use one of these words, shortest first,
   each with a recording. */
function sentencesFor(unit, idxs) {
  const want = new Set(idxs);
  const out = [];
  for (const r of (SPEECH.speak[unit.id] || []).concat(SPEECH.listen[unit.id] || [])) {
    const row = SPEECH.rows[r];
    if (!row || !row[1] || out.some((s) => s.ru === row[0]) || !hasRealAudio(row[0])) continue;
    const toks = String(row[0]).match(CYRILLIC) || [];
    if (!toks.some((tok) => (IX[fold(tok)] || []).some((i) => want.has(i)))) continue;
    out.push({ ru: row[0], en: row[1], kind: "sentence" });
  }
  return out.sort((a, b) => a.ru.length - b.ru.length).slice(0, SENTENCES_PER_GROUP);
}

/* Every group of the course with a recording for its words, in course order.
   The same for every learner, so built once. */
let COURSE = null;
export function courseGroups() {
  if (COURSE) return COURSE;
  COURSE = [];
  STAGES.forEach((s, k) => {
    for (const u of [s.core].concat(s.branches)) {
      for (const [name, , ws] of (u.gr || [])) {
        const idxs = ws.filter((i) => L[i] && hasRealAudio(wordOf(i)) && firstSense(L[i]));
        if (idxs.length) COURSE.push({ name, chapter: k + 1, unit: u, idxs, items: idxs.map(itemOf) });
      }
    }
  });
  return COURSE;
}
let EPISODES = null;
export const episodes = () => (EPISODES = EPISODES || buildEpisodes(courseGroups()));

const scoreOf = (st, b) => (st.seen && st.seen[b] ? familiarity(cardFor(st.seen[b]), rankOf(b)) || 0 : 0);

/* Your own playlists: the course's groups narrowed to your words. `studied`
   is the weakest few groups; `trouble` every trouble word in its group;
   `learned:N` what you have studied of chapter N, in the course's order. */
export function ownPlaylist(st, which) {
  const seen = st.seen || {};
  const trouble = which === "trouble" ? new Set(troubleWords(st)) : null;
  const chapter = /^learned:(\d+)$/.test(which) ? Number(which.slice(8)) : null;
  const keep = (it) => (trouble ? trouble.has(it.b) : !!seen[it.b]);
  const groups = courseGroups()
    .filter((g) => chapter === null || g.chapter === chapter)
    .map((g) => {
      const items = g.items.filter(keep);
      return { ...g, items, idxs: g.idxs.filter((i) => keep({ b: L[i].b })),
               score: items.reduce((s, it) => s + scoreOf(st, it.b), 0) / Math.max(1, items.length) };
    })
    .filter((g) => g.items.length);
  if (trouble || chapter !== null) return groups;
  return groups.filter((g) => g.items.length >= 2).sort((a, b) => a.score - b.score).slice(0, REVIEW_GROUPS);
}

/* **Sentence drives** (core/drive.js sentenceDrive): a few sentences a video
   really says, each built up to. A unit's goal video gives its lines, a few a
   drive, in the video's order; a film part its key lines. Ids are strings:
   `v:<unit>:<part>` and `f:<film>:<part>`. The same for every learner. */
const wordsOfLine = (ru) => {
  const out = [], seen = new Set();
  for (const tok of String(ru).match(CYRILLIC) || []) {
    const i = (IX[fold(tok)] || [])[0];
    if (i === undefined || seen.has(i) || !L[i] || !firstSense(L[i])) continue;
    seen.add(i);
    out.push(itemOf(i));
  }
  return out;
};
const targetOf = (line) => ({ ru: line.ru, en: line.en, words: wordsOfLine(line.ru) });
// A speed id → the rate both languages play at; an old profile's unknown id is relaxed.
const rateOf = (id) => DRIVE_RATES[id] || DRIVE_RATES.relaxed;
/* How rare a line's rarest word is (the lemma index is the frequency order;
   a word the course does not study counts as rarer than any it does). */
const UNSTUDIED = 1e5;
const rarity = (ru) => Math.max(0, ...(String(ru).match(CYRILLIC) || []).map((tok) => {
  const i = (IX[fold(tok)] || [])[0];
  return i === undefined ? UNSTUDIED : i;
}));
/* Not asked whether its recording is here: every video line, studied word and
   piece is a bought clip, and one whose chapter pack has not been fetched yet
   answers "no" today and "yes" tomorrow, while these lists are built once.
   Opening a drive asks for its packs (warmClips). */
/* **The lines a drive may build towards** (the owner, 2026-12-01: "focus a
   little better on selecting common words… Useful phrases. Common words.
   Digestible"): a video's line or a pool sentence that is one short thing one
   person says (core/drive.js digestible) and is made only of words the course
   studies, none rarer than COMMON_MAX. «А тут такос и начос» is a line its
   video says and not one a learner needs. Each knows the chapter it belongs
   to and how rare its rarest word is. Built once. */
export const COMMON_MAX = 2500;
let LINES = null;
export function driveLines() {
  if (LINES) return LINES;
  LINES = [];
  const seen = new Set();
  const add = (ru, en, video, chapter, unit, t) => {
    if (!ru || !en || seen.has(fold(ru)) || DRIVE_SKIP.has(fold(ru)) || !digestible(ru)) return;
    const rare = rarity(ru);
    if (rare > COMMON_MAX) return;
    seen.add(fold(ru));
    const idxs = [...new Set((String(ru).match(CYRILLIC) || []).map((tok) => (IX[fold(tok)] || [])[0]).filter((i) => i !== undefined))];
    LINES.push({ ru, en, video, chapter, unit, t: t || 0, rare, idxs });
  };
  STAGES.forEach((s, k) => {
    for (const u of [s.core].concat(s.branches)) {
      for (const l of videoLines(u)) add(l.ru, l.en, true, k + 1, u.id, l.t);
    }
  });
  STAGES.forEach((s, k) => {
    for (const u of [s.core].concat(s.branches)) {
      for (const r of (SPEECH.speak[u.id] || []).concat(SPEECH.listen[u.id] || [])) {
        const row = SPEECH.rows[r];
        if (row) add(row[0], row[1], false, k + 1, u.id, 0);
      }
    }
  });
  return LINES;
}
// Commonest words first, then the shorter line.
const easier = (a, b) => (a.rare - b.rare) || (a.ru.length - b.ru.length);
/* A few lines that are not the same line again: a pool holds «Я читаю книгу»
   six ways, and four of them is not a drive. One line for each rarest word
   (`rare` is that word's lemma), and none a word apart from one chosen. */
const wordsIn = (ru) => new Set((String(ru).match(CYRILLIC) || []).map((w) => fold(w)));
const nearCopy = (a, b) => {
  const x = wordsIn(a), y = wordsIn(b);
  let shared = 0; for (const w of x) if (y.has(w)) shared++;
  return shared >= Math.max(x.size, y.size) - 1;
};
function varied(lines, n, chosen = []) {
  const out = [];
  for (const l of lines) {
    if (out.length >= n) break;
    const all = chosen.concat(out);
    // Two lines a rarest word at most: a unit's own word may lead more than one.
    if (all.filter((c) => c.rare === l.rare).length >= 2 || all.some((c) => nearCopy(c.ru, l.ru))) continue;
    out.push(l);
  }
  return out;
}

let SENTENCE_EPISODES = null;
export function sentenceEpisodes() {
  if (SENTENCE_EPISODES) return SENTENCE_EPISODES;
  const out = [];
  const all = driveLines();
  STAGES.forEach((s, k) => {
    for (const u of [s.core].concat(s.branches)) {
      /* The video's own lines first, in its order; a unit whose video says
         too few good ones is made up from its pool, easiest first. */
      const mine = all.filter((l) => l.unit === u.id);
      const video = varied(mine.filter((l) => l.video).sort(easier), VIDEO_SENTENCES);
      const pool = varied(mine.filter((l) => !l.video).sort(easier), Math.max(0, VIDEO_SENTENCES - video.length), video);
      const lines = video.sort((a, b) => a.t - b.t).concat(pool);
      const parts = sentenceParts(lines);
      parts.forEach((ls, p) => out.push({
        id: `v:${u.id}:${p + 1}`, sentences: true, chapter: k + 1, title: u.name, video: u.v ? u.v.title : "",
        videoId: u.v ? u.v.id : null, part: p + 1, parts: parts.length, targets: ls.map(targetOf),
      }));
    }
  });
  for (const fid in FILMS) {
    for (const p of partsOf(FILMS[fid])) {
      const lines = (p.moments || []).filter((m) => m.ru && m.en);
      if (!lines.length) continue;
      out.push({ id: `f:${fid}:${p.n}`, sentences: true, film: fid, title: `${FILMS[fid].title} · ${p.n}`, video: p.title,
                 videoId: p.id, part: p.n, parts: (FILMS[fid].parts || []).length, targets: lines.map(targetOf) });
    }
  }
  return (SENTENCE_EPISODES = out);
}

/* **Today** (the owner, 2026-12-01: "it's the same exact options as
   yesterday. Each day should be somewhat similar to the flashcard reviews
   where it has some review concept, some current chapter work and some novel
   items to help build more… different avenues to learn the same material at a
   pace appropriate to the learner and curated for the learner"). A block is
   DAILY's mix:

     review   a sentence for a card the review holds now, most overdue first,
              then weakest (a sentence card as it stands; a word card brings
              a line that uses it, and is taught first);
     current  a line of the chapter being worked on, made of words already met;
     fresh    a line from here or the next chapter with one or two words not
              yet met, the commonest such word first.

   A sentence driven in the last DRIVE_FRESH_DAYS (st.driveHeard) is passed
   over while there are others, which is what makes tomorrow's drive not
   today's. Short of a bucket, the block is made up from the others. */
// Cards looked at for a sentence: wide, since many cards have no short one.
const PERSONAL_SCAN = 400;
export const PERSONAL_SENTENCES = DAILY.review + DAILY.current + DAILY.fresh;
let LINE_INDEX = null;                    // lemma index → lines, easiest first
const lineIndex = () => {
  if (LINE_INDEX) return LINE_INDEX;
  LINE_INDEX = new Map();
  for (const line of driveLines().slice().sort((a, b) => (b.video - a.video) || easier(a, b))) {
    for (const i of line.idxs) {
      if (!LINE_INDEX.has(i)) LINE_INDEX.set(i, []);
      LINE_INDEX.get(i).push(line);
    }
  }
  return LINE_INDEX;
};
let ROW_OF = null;
const rowOf = (ru) => {
  if (!ROW_OF) { ROW_OF = new Map(); for (const row of SPEECH.rows || []) ROW_OF.set(fold(row[0]), row); }
  return ROW_OF.get(fold(ru));
};

export function personalTargets(st, now = Date.now(), skip = null) {
  const seen = st.seen || {};
  const heard = st.driveHeard || {};
  const day = today();
  const used = new Set(skip || []);
  const blocked = (ru) => used.has(ru) || isLowPriority(st, ru);
  const stale = (ru) => typeof heard[ru] === "number" && day - heard[ru] < DRIVE_FRESH_DAYS;
  const out = [];
  // One sentence for each rarest word in a block, and none a word apart from another.
  const clash = (ru) => { const r = rarity(ru); return out.some((x) => x.rare === r || nearCopy(x.ru, ru)); };
  const take = (target, from) => { used.add(target.ru); out.push({ ...target, from, rare: rarity(target.ru) }); };
  const met = (i) => !!(L[i] && seen[L[i].b]);

  // Review: the cards the schedule holds now.
  const cards = [];
  for (const b in seen) {
    const card = cardFor(seen[b]);
    if (!card || isLowPriority(st, b)) continue;
    const due = typeof card.dueAt === "number" ? card.dueAt : Infinity;
    cards.push({ b, overdue: due <= now ? now - due : -1, score: familiarity(card, rankOf(b)) || 0 });
  }
  cards.sort((a, b) => (b.overdue - a.overdue) || (a.score - b.score));
  const review = (fresh) => {
    for (const c of cards.slice(0, PERSONAL_SCAN)) {
      if (out.filter((x) => x.from === "review").length >= DAILY.review) break;
      if (/\s/.test(c.b)) {
        const row = rowOf(c.b);
        if (row && row[1] && digestible(row[0], 10) && !DRIVE_SKIP.has(fold(row[0])) && !blocked(row[0]) && !clash(row[0]) && !(fresh && stale(row[0]))) {
          take(targetOf({ ru: row[0], en: row[1] }), "review");
        }
        continue;
      }
      const i = (IX[fold(c.b)] || []).find((k) => L[k] && L[k].b === c.b);
      if (i === undefined) continue;
      const line = (lineIndex().get(i) || []).find((l) => !blocked(l.ru) && !clash(l.ru) && !(fresh && stale(l.ru)));
      if (!line) continue;
      const t = targetOf(line);
      take({ ...t, words: t.words.map((w) => (w.i === i ? { ...w, want: true } : w)) }, "review");
    }
  };
  review(true);
  if (!out.length) review(false);

  // The chapter being worked on, and what lies just ahead of the learner.
  const chapter = routePosition(st).stage + 1;
  const unmet = (l) => l.idxs.filter((i) => !met(i));
  const pick = (from, n, lines) => {
    for (const fresh of [true, false]) {
      for (const l of lines) {
        if (out.filter((x) => x.from === from).length >= n) return;
        if (blocked(l.ru) || clash(l.ru) || (fresh && stale(l.ru))) continue;
        take(targetOf(l), from);
      }
    }
  };
  const all = driveLines();
  pick("current", DAILY.current,
    all.filter((l) => l.chapter === chapter && !unmet(l).length).sort(easier));
  pick("fresh", DAILY.fresh,
    all.filter((l) => l.chapter <= chapter + 1 && unmet(l).length >= 1 && unmet(l).length <= 2)
      .sort((a, b) => (Math.min(...unmet(a)) - Math.min(...unmet(b))) || easier(a, b)));
  // Short of a bucket (a new learner has no cards; a finished one nothing
  // ahead): the easiest lines up to here.
  if (out.length < PERSONAL_SENTENCES) {
    pick("more", PERSONAL_SENTENCES - out.length, all.filter((l) => l.chapter <= chapter).sort(easier));
  }
  return out;
}

/* What a playlist id plays: an episode number, a sentence drive's id, "mine"
   (your cards), "studied", "trouble" or "learned:N". */
export function playlistOf(st, id) {
  if (id === "mine") {
    const targets = personalTargets(st);
    return targets.length ? { id, sentences: true, personal: true, title: "Today", video: "", targets } : null;
  }
  if (/^[vf]:/.test(String(id))) return sentenceEpisodes().find((e) => e.id === id) || null;
  if (id === "studied" || id === "trouble" || /^learned:\d+$/.test(String(id))) {
    const groups = ownPlaylist(st, id);
    const title = id === "trouble" ? "Trouble words" : id === "studied" ? "Your words"
      : `Chapter ${id.slice(8)} · your words`;
    return { id, title, groups };
  }
  return episodes().find((e) => e.id === id) || null;
}

/* A playlist without what the learner has set aside as low priority, and —
   with "Skip what I know well" on (the owner, 2026-11-30: "the option to remove
   mastered words/sentences that way it's more efficient") — without the words
   and sentence cards the learner holds well (WELL_LEARNED). */
/* Well learned, for a drive: the card's own memory at WELL_LEARNED or better.
   Not the score a word shows (wordScore), which counts its forms and its use:
   that keeps a word nobody has drilled the cases of near 50 for ever, so the
   option skipped almost nothing (the owner, 2026-11-30: "ensure words that
   are considered well learned by the learner aren't repeated in isolation…
   Same with well learned sentences"). A drive asks what a word means and how
   it is said, which is what the card remembers. */
export const WELL_LEARNED = 60;
export function trimmed(st, list, skipMastered) {
  const seen = st.seen || {};
  const gone = (key) => !!key && (isLowPriority(st, key)
    || (skipMastered && !!seen[key] && (familiarity(cardFor(seen[key]), rankOf(key)) || 0) >= WELL_LEARNED));
  if (list.targets) {
    const targets = list.targets.filter((s) => !gone(s.ru))
      .map((s) => ({ ...s, words: s.words.filter((w) => w.want || !gone(w.b)) }));
    return { ...list, targets };
  }
  const groups = (list.groups || []).map((g) => {
    const items = g.items.filter((it) => !gone(it.b));
    return { ...g, items, idxs: (g.idxs || []).filter((i) => L[i] && !gone(L[i].b)) };
  }).filter((g) => g.items.length);
  return { ...list, groups };
}

const withSentences = (groups) =>
  groups.map((g) => ({ ...g, sentences: g.sentences || sentencesFor(g.unit, g.idxs) }));

/* One list: the three choices as rows opening their options (ui.js
   OptionRow), the switches under them. */
function DriveOptions({ prefs, onChange, onClose }) {
  const o = drivePrefs(prefs);
  const set = (k) => (v) => onChange({ ...o, [k]: v });
  const rows = [
    ["Prompt", "direction", DRIVE_OPTIONS.direction],
    ["Pause to answer", "pause", DRIVE_OPTIONS.pause],
    ["Russian speed", "speed", DRIVE_OPTIONS.speed],
    ["Repetition", "repeat", DRIVE_OPTIONS.repeat],
  ];
  return (
    <Sheet onClose={onClose} testID="drive-options" title="Drive options" maxHeight="88%"
           footer={<Btn block kind="pri" testID="drive-apply" label="Done" style={{ marginTop: 8 }} onPress={onClose} />}>
      <List>
        {rows.map(([label, key, options]) => (
          <OptionRow key={key} testID={`drive-opt-${key}`} title={label} options={options} value={o[key]} onPick={set(key)} />
        ))}
        <ToggleRow title="Voice commands" value={o.voice} onValueChange={set("voice")} testID="drive-opt-voice" />
        <ToggleRow title="Check my answers" value={o.interactive} onValueChange={set("interactive")} testID="drive-opt-interactive" />
        <ToggleRow title="Skip what I know well" value={o.mastered} onValueChange={set("mastered")} testID="drive-opt-mastered" />
        <ToggleRow title="Play the next episode" value={o.next} onValueChange={set("next")} testID="drive-opt-next" />
        <ToggleRow title="Russian twice" value={o.twice} onValueChange={set("twice")} testID="drive-opt-twice" />
        <ToggleRow title="Sentences" value={o.sentences} onValueChange={set("sentences")} testID="drive-opt-sentences" />
        <ToggleRow title="Say each group's name" value={o.names} onValueChange={set("names")} testID="drive-opt-names" />
      </List>
    </Sheet>
  );
}

/* About how long: the script without its sentences (finding those scans the
   pools, which is not worth doing for every row) plus a sentence's worth a group. */
const SENTENCE_MS = 9000;
const minutesOf = (groups, prefs) => {
  const ms = driveLength(driveScript(groups, { ...prefs, sentences: false }))
    + (prefs.sentences ? groups.length * SENTENCES_PER_GROUP * SENTENCE_MS : 0);
  return Math.max(1, Math.round(ms / 60000));
};

/* The playlist: your own two, then each chapter's episodes. A row is what it
   holds and how long it is, nothing else: "Part 2 of 3" beside a numbered
   badge, and a "Words you've learned" row under every chapter, read as
   clutter (the owner, 2026-11-30: "Everything here is sort of confusing").
   Your words, at the top, is the one review of what has been studied. */
export function DriveList({ navigation, route }) {
  const t = useTheme();
  const { st, ready, update } = useSession();
  const prefs = drivePrefs(st.drivePrefs);
  const [cog, setCog] = useState(false);
  // The header menu's "Drive options" row (headermenu.js).
  useHeaderOptions(route, () => setCog(true), "Drive options");
  const eps = useMemo(() => episodes(), []);
  const own = useMemo(() => (ready ? {
    studied: ownPlaylist(st, "studied"), trouble: ownPlaylist(st, "trouble"),
  } : { studied: [], trouble: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready]);
  const done = st.driveDone || {};
  // Up next: the first episode holding a word you have not studied yet.
  const upNext = useMemo(() => (eps.find((e) => e.groups.some((g) => g.items.some((it) => !(st.seen || {})[it.b]))) || {}).id,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready]);
  const open = (id) => navigation.navigate("DriveEpisode", { id });
  const prefsKey = JSON.stringify(prefs);
  const lengths = useMemo(() => eps.map((e) => minutesOf(e.groups, prefs)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eps, prefsKey]);
  const countOf = (groups) => groups.reduce((s, g) => s + g.items.length, 0);
  const plural = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const at = (route && route.params) || {};
  const [tab, setTab] = useState(at.tab === "words" ? "words" : "sentences");
  const sents = useMemo(() => sentenceEpisodes(), []);
  const sentMinutes = useMemo(
    () => Object.fromEntries(sents.map((e) => [e.id, Math.max(1, Math.round(driveLength(sentenceDrive(e.targets, prefs)) / 60000))])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sents, prefsKey]);
  // Worked out after the list has drawn: it scans every sentence once.
  const [hasMine, setHasMine] = useState(false);
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setTimeout(() => setHasMine(personalTargets(st).length > 0), 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  const sentNext = (sents.find((e) => !done[e.id]) || {}).id;
  /* Two levels (the owner, 2026-12-01, of forty rows in one scroll: "really
     ugly… one topic and then more specific subtopics but allow the user to
     navigate to the subtopic so it's not all just a slap in the face out the
     gate"). The first screen is what to do now and the ten chapters, a row
     each; a chapter is its own screen, pushed, so Back returns to the list. */
  const chapter = at.chapter || null, film = at.film || null;
  useEffect(() => {
    // Short: six header buttons leave a title room for about nine letters.
    const title = chapter ? `Chapter ${chapter}` : film ? (FILMS[film] || {}).title : null;
    if (title && navigation.setOptions) navigation.setOptions({ title });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, film]);
  const into = (params) => (navigation.push || navigation.navigate)("Drive", { ...params, tab });
  /* A chapter's drives as stops on a line (the owner, 2026-12-01: "rather than
     words, try and use symbols… little dots connected like the metro where a
     green dot is complete, orange is in progress, red is not complete"). The
     words are kept for a screen reader. */
  const stops = (list, next) => {
    const n = list.filter((e) => done[e.id]).length;
    return (
      <View testID="drive-stops" accessible accessibilityLabel={`${n} of ${list.length} done`}
            style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
        {list.map((e, k) => {
          const state = done[e.id] ? "done" : e.id === next ? "next" : "todo";
          const hue = state === "done" ? t.good : state === "next" ? t.warn : t.bad;
          return (
            <React.Fragment key={e.id}>
              {k > 0 ? <View style={{ width: 14, height: 2, backgroundColor: t.line }} /> : null}
              <View testID={`drive-stop-${state}`}
                    style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: hue }} />
            </React.Fragment>
          );
        })}
      </View>
    );
  };
  const Chevron = () => <Muted style={{ fontSize: 20 }}>›</Muted>;
  const sentRow = (e, title) => (
    <Row key={e.id} testID={`drive-sentences-${e.id}`} onPress={() => open(e.id)}>
      <Thumb n={e.part} done={!!done[e.id]} tone={e.id === sentNext ? "brand" : undefined} />
      <RowText title={title} sub={`${plural(e.targets.length, "sentence")} · ${sentMinutes[e.id]} min`} />
    </Row>
  );
  const tabs = <SegmentTabs testID="drive-tabs" value={tab} onPick={setTab}
                            options={[{ id: "sentences", name: "Sentences" }, { id: "words", name: "Words" }]} />;
  const options = cog ? <DriveOptions prefs={prefs} onChange={(next) => update((p) => ({ ...p, drivePrefs: next }))}
                                      onClose={() => setCog(false)} /> : null;

  // One film: its parts.
  if (film) {
    const mine = sents.filter((e) => e.film === film);
    return (
      <Screen>
        <List>{mine.map((e) => sentRow(e, e.video))}</List>
        {options}
      </Screen>
    );
  }

  // One chapter: its drives, under the unit each works towards.
  if (chapter && tab === "sentences") {
    const mine = sents.filter((e) => e.chapter === chapter);
    const units = [...new Set(mine.map((e) => e.title))];
    return (
      <Screen>
        {units.map((name, k) => (
          <View key={name} testID={`drive-unit-${k}`}>
            <SectionLabel gap={k > 0}>{name}</SectionLabel>
            <List>{mine.filter((e) => e.title === name).map((e) => sentRow(e, `Part ${e.part}`))}</List>
          </View>
        ))}
        {options}
      </Screen>
    );
  }
  if (chapter) {
    const mine = eps.filter((e) => e.chapter === chapter);
    return (
      <Screen>
        <List>
          {mine.map((e) => (
            <Row key={e.id} testID={`drive-episode-${e.id}`} onPress={() => open(e.id)}>
              <Thumb n={e.id} done={!!done[e.id]} tone={e.id === upNext ? "brand" : undefined} />
              <RowText title={e.title} sub={`${e.words} words · ${lengths[e.id - 1]} min`} />
            </Row>
          ))}
        </List>
        {options}
      </Screen>
    );
  }

  // The first screen: what to do now, then a row a chapter.
  const chapterRows = (list, next, prefix) => STAGES.map((s, k) => {
    const mine = list.filter((e) => e.chapter === k + 1);
    if (!mine.length) return null;
    return (
      <Row key={s.n} testID={`${prefix}-${k + 1}`} onPress={() => into({ chapter: k + 1 })}>
        <Thumb n={k + 1} done={mine.every((e) => done[e.id])}
               tone={mine.some((e) => e.id === next) ? "brand" : undefined} />
        <RowText title={s.title || `Chapter ${k + 1}`}>{stops(mine, next)}</RowText>
        <Chevron />
      </Row>
    );
  });

  if (tab === "sentences") {
    const nextUp = sents.find((e) => e.id === sentNext);
    const films = Object.keys(FILMS).filter((fid) => sents.some((e) => e.film === fid));
    return (
      <Screen>
        {tabs}
        <View style={{ marginTop: 16 }}><List>
          <Row testID="drive-mine" onPress={hasMine ? () => open("mine") : undefined} disabled={!hasMine}>
            <Thumb id="drive" tone="brand" />
            <RowText title="Today" sub={hasMine ? "Review · your chapter · new" : "Nothing yet"} />
          </Row>
          {nextUp ? (
            <Row testID="drive-resume" onPress={() => open(nextUp.id)}>
              <Thumb id="drive" tone="info" />
              <RowText title="Continue the course" sub={nextUp.film ? nextUp.video : `${nextUp.title}${nextUp.parts > 1 ? ` · ${nextUp.part}` : ""}`} />
            </Row>
          ) : null}
        </List></View>
        <SectionLabel gap>Chapters</SectionLabel>
        <List>{chapterRows(sents, sentNext, "drive-sentences-chapter")}</List>
        {films.length ? (
          <>
            <SectionLabel gap>Films</SectionLabel>
            <List>
              {films.map((fid) => {
                const mine = sents.filter((e) => e.film === fid);
                return (
                  <Row key={fid} testID={`drive-film-${fid}`} onPress={() => into({ film: fid })}>
                    <Thumb id="drive" done={mine.every((e) => done[e.id])} />
                    <RowText title={FILMS[fid].title}>{stops(mine, sentNext)}</RowText>
                    <Chevron />
                  </Row>
                );
              })}
            </List>
          </>
        ) : null}
        {options}
      </Screen>
    );
  }

  return (
    <Screen>
      {tabs}
      <View style={{ marginTop: 16 }}><List>
        <Row testID="drive-own-studied" onPress={own.studied.length ? () => open("studied") : undefined}
             disabled={!own.studied.length}>
          <Thumb id="drive" tone="info" />
          <RowText title="Your words"
                   sub={own.studied.length ? plural(countOf(own.studied), "word") : "Study some words first"} />
        </Row>
        <Row testID="drive-own-trouble" onPress={own.trouble.length ? () => open("trouble") : undefined}
             disabled={!own.trouble.length}>
          <Thumb id="drive" tone="info" />
          <RowText title="Trouble words"
                   sub={own.trouble.length ? plural(countOf(own.trouble), "word") : "None right now"} />
        </Row>
      </List></View>
      <SectionLabel gap>Chapters</SectionLabel>
      <List>{chapterRows(eps, upNext, "drive-chapter")}</List>
      {options}
    </Screen>
  );
}

/* A key big enough for a car mount: the label large, a lip to press into,
   lit in the brand tint while its state is on. */
/* How many of an episode's groups the opening screen lists before "+ N more". */
const GROUPS_SHOWN = 5;
/* A pause from the headset followed by a resume inside this is "again". */
const REMOTE_AGAIN_MS = 1500;

function Key({ label, on, onPress, testID, style, size = "normal", children, hint, primary }) {
  const t = useTheme();
  const big = size === "big";
  return (
    <Lift testID={testID} onPress={onPress} label={hint} state={on === undefined ? undefined : { selected: !!on }}
          edge={primary ? t.brandDim : on ? t.brandDim : t.surface3}
          fill={primary ? t.brand : on ? t.brandBg : t.surface2}
          border={primary ? t.brand : on ? t.brand : t.line} r={radius.lg} bw={1} style={[{ flex: 1 }, style]}>
      <View style={{ minHeight: big ? 96 : 68, alignItems: "center", justifyContent: "center",
                     paddingHorizontal: 8, gap: 4 }}>
        {children}
        {label ? (
          <Text selectable={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                style={{ color: on ? t.brandInk : t.ink, fontSize: big ? T.title : T.head,
                         fontWeight: "700", textAlign: "center" }}>{label}</Text>
        ) : null}
      </View>
    </Lift>
  );
}

const Glyph = ({ d, size = 30, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}><Path d={d} /></Svg>
);

/* The microphone, lit while it is listening, crossed when voice is off. */
function Mic({ state, onPress }) {
  const t = useTheme();
  const on = state !== "off";
  const live = state === "listening";
  const color = live ? t.brand : on ? t.ink2 : t.ink3;
  return (
    <Pressable testID="drive-voice" accessibilityRole="button" onPress={onPress}
               accessibilityLabel={on ? "Voice commands on" : "Voice commands off"}
               accessibilityState={{ selected: on }} hitSlop={8}
               style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
                        borderWidth: 1, borderColor: live ? t.brand : t.line,
                        backgroundColor: live ? t.brandBg : t.surface }}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}
           strokeLinecap="round" strokeLinejoin="round">
        <Path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
        <Path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" />
        {!on ? <Line x1="3" y1="3" x2="21" y2="21" /> : null}
      </Svg>
    </Pressable>
  );
}

/* The focus a word offers: a verb its tenses, anything declined its cases. */
function focusChoices(entry) {
  if (!entry) return [];
  const tables = focusTables(entry);
  if (!tables.length) return [];
  if (entry.p === "verb") {
    return tables.map((t) => {
      const name = focusTableName(t.title, entry);
      const id = /^Present/.test(t.title) ? (entry.a === "perfective" ? "future" : "present")
        : /^Past/.test(t.title) ? "past" : "imperative";
      return { id, name };
    });
  }
  const rows = new Set(tables.flatMap((t) => t.rows.map((r) => r[0])));
  return FOCUS.filter((f) => f.row && rows.has(f.row)).map((f) => ({ id: f.id, name: f.name }));
}

/* One episode, played. Chains into the next without letting the lock screen
   go, so a locked phone carries on from episode to episode. */
export function DriveEpisode({ route, navigation }) {
  const t = useTheme();
  const { st, ready, update } = useSession();
  const prefs = drivePrefs(st.drivePrefs);
  const [id, setId] = useState(route && route.params ? route.params.id : 1);
  /* Your cards runs on (the owner, 2026-11-30: "personal mode should just be
     continuous until stopped (unless a sleep time is set)"): each round is the
     next few sentences, the ones already driven this sitting left out, and
     round again from the top when there are no more. */
  const [round, setRound] = useState(0);
  const driven = useRef(new Set());
  const list = useMemo(() => {
    if (!ready) return null;
    let base;
    if (id === "mine") {
      let targets = personalTargets(st, Date.now(), driven.current);
      if (!targets.length && driven.current.size) { driven.current = new Set(); targets = personalTargets(st); }
      base = targets.length ? { id, sentences: true, personal: true, title: "Today", video: "", targets } : null;
    } else base = playlistOf(st, id);
    return base ? trimmed(st, base, prefs.mastered) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, id, round, prefs.mastered]);
  const groups = useMemo(() => (list && list.groups ? withSentences(list.groups) : []), [list]);
  const script = useMemo(() => (list && list.sentences
    // A pool sentence's pieces may not be recorded: a piece without a clip is left out.
    ? sentenceDrive(list.targets, { ...prefs, has: hasRealAudio }) : driveScript(groups, prefs)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, groups, JSON.stringify(prefs)]);
  // The packs this drive's recordings are in, asked for as it opens.
  useEffect(() => { warmClips(script.filter((x) => x.t === "ru").map((x) => x.text)); }, [script]);
  const [state, setState] = useState("idle");          // idle | playing | paused | done
  const stateRef = useRef("idle");
  const go = (s) => { stateRef.current = s; setState(s); };
  const [now, setNow] = useState(null);                // { item, group, at, of }
  /* The answer is not on screen until it is said (the owner, 2026-11-30:
     "make the answer/response fade in rather than being there by default"):
     `answer` is which side is the answer, `shown` whether it has been given. */
  const [answer, setAnswer] = useState({ side: null, shown: true });
  const answerRef = useRef(null);
  /* One value a side, each bound to its own view for good. One shared value
     moved between the two views left the wrong side hidden on a device: the
     native driver had already set the view it was leaving (emulator, 2026-11-30). */
  const fades = useRef({ en: new Animated.Value(1), ru: new Animated.Value(1) }).current;
  const reveal = () => {
    const side = answerRef.current;
    if (!side) return;
    answerRef.current = null;
    setAnswer((a) => ({ ...a, shown: true }));
    Animated.timing(fades[side], { toValue: 1, duration: 450, useNativeDriver: true }).start();
  };
  const [focus, setFocus] = useState(null);            // { only, choices } while the word's tables play
  const focusRef = useRef(null);                       // { script, only }
  const [looping, setLooping] = useState(false);
  const loop = useRef(false);
  const onceMore = useRef(false);
  const [heard, setHeard] = useState(null);
  const [waiting, setWaiting] = useState(false);        // Feedback is waiting for an answer
  const [sleep, setSleep] = useState(null);            // the minute the drive stops at, ms
  const sleepRef = useRef(null);
  const [sleepPick, setSleepPick] = useState(false);
  const [why, setWhy] = useState(null);                // why it ended: "sleep"
  const run = useRef(0);
  const at = useRef(0);                                // the current mark in the active script
  const markAt = useRef(0);                            // the current mark in the main script
  const chain = useRef(false);                         // the next episode should start on its own
  const live = useRef({});
  live.current = { script, groups, list };
  const voice = useRef(prefs.voice);
  voice.current = prefs.voice;
  const voiceDown = useRef(false);                     // this sitting's recogniser refused: no more tries
  const speed = useRef(prefs.speed);                   // read by a run already under way
  speed.current = prefs.speed;
  // Feedback: on, an answered pause listens for the answer and checks it.
  const [inter, setInterState] = useState(!!prefs.interactive);
  const interRef = useRef(!!prefs.interactive);
  // The saved choice, once the profile has loaded (before that it is the default's).
  useEffect(() => { interRef.current = !!prefs.interactive; setInterState(!!prefs.interactive); },
    [ready, prefs.interactive]);
  const pendingAnswer = useRef(null);                  // resolves the attempt being listened to
  const removed = useRef(new Set());                   // taken out of this drive: a word's key or a sentence
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [menu, setMenu] = useState(false);          // Night: the keys not needed at the wheel
  const night = !!look.bare;
  const words = useWords();
  const heardText = useRef("");
  const pausedListen = useRef(false);
  const recRef = useRef(null);
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; run.current++; stop(); stopCarrier(); }, []);

  const active = () => (focusRef.current ? focusRef.current.script : live.current.script);
  const marksOf = (sc) => sc.map((s, k) => (s.t === "mark" ? k : -1)).filter((k) => k >= 0);

  const show = (k, hide) => {
    const sc = active();
    const s = sc[k];
    const ms = marksOf(sc);
    const gs = live.current.groups;
    const group = s.focus ? (focusRef.current ? focusRef.current.entry.w || focusRef.current.entry.b : "")
      : s.label ? s.label : gs[s.group] ? gs[s.group].name : "";
    setNow({ item: s.item, group, at: ms.indexOf(k), of: ms.length });
    // Playing, the answer waits for its turn; a piece being built or an item
    // stepped to while paused shows whole.
    const side = hide && !s.build ? (s.hear ? "en" : "ru") : null;
    answerRef.current = side;
    for (const which of ["en", "ru"]) { fades[which].stopAnimation(); fades[which].setValue(which === side ? 0 : 1); }
    setAnswer({ side, shown: !side });
  };

  const finish = () => {
    const mine = live.current.list;
    const episode = typeof id === "number" || !!(mine && mine.sentences);
    /* What was driven today, so tomorrow's drive is not today's (personalTargets). */
    const said = mine && mine.targets ? mine.targets.map((s) => s.ru) : [];
    update((p) => {
      const heard = { ...(p.driveHeard || {}) };
      for (const ru of said) heard[ru] = today();
      const kept = Object.entries(heard).sort((a, b) => b[1] - a[1]).slice(0, DRIVE_HEARD_KEPT);
      return { ...p, driveHeard: Object.fromEntries(kept),
               driveDone: episode ? { ...(p.driveDone || {}), [id]: today() } : (p.driveDone || {}) };
    });
    // The next one: the next number, or the next sentence drive of the same
    // video or film (a drive towards one video does not run on into another).
    let next = null;
    if (prefs.next && typeof id === "number") next = episodes().some((e) => e.id === id + 1) ? id + 1 : null;
    else if (prefs.next && mine && mine.sentences) {
      const all = sentenceEpisodes();
      const after = all[all.findIndex((e) => e.id === id) + 1];
      // On into the next block, whatever video it works towards (the owner,
      // 2026-12-01: "automatically continue to the next block if it completes");
      // a film stays inside the film.
      next = after && (after.film || null) === (mine.film || null) ? after.id : null;
    }
    focusRef.current = null; setFocus(null); setLoop(false);
    if (mine && mine.personal) {
      for (const s of mine.targets) driven.current.add(s.ru);
      chain.current = true;
      markAt.current = 0; at.current = 0;
      setNow(null);
      setRound((r) => r + 1);                          // the effect below plays the next few
      return;
    }
    if (next) {
      chain.current = true;
      markAt.current = 0; at.current = 0;
      setNow(null);
      setId(next);                                     // the effect below plays it
      return;
    }
    go("done");
    stopCarrier();
  };

  /* The sleep timer ran out: everything stops, and the screen says why. */
  const sleepOver = () => {
    run.current++; stop(); stopCarrier();
    sleepRef.current = null; setSleep(null);
    setWhy("sleep");
    go("done");
  };

  /* Android gives no microphone to an app in the background, so a locked
     phone or another app in front means no ear: an attempt there would only
     fail, and an engine that throws is taken as refusing for the sitting. */
  const appActive = useRef(AppState.currentState !== "background" && AppState.currentState !== "inactive");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { appActive.current = s === "active"; });
    return () => { if (sub && sub.remove) sub.remove(); };
  }, []);

  /* Listening inside a pause. Opened as the pause opens, put down as it ends;
     a word still arriving at the end gets TAIL_MS to finish. */
  const listening = () => voice.current && !voiceDown.current && appActive.current && stateRef.current === "playing";
  const gapWithEar = async (ms, gone) => {
    const ear = listening();
    if (ear) { heardText.current = ""; recRef.current.listen({ lang: LANG_EN }); }
    await waitMs(ms, gone);
    if (!ear) return;
    if (heardText.current && !gone()) await waitMs(TAIL_MS, gone);
    // Superseded, the ear is somebody else's now: a command restarted the
    // drive, and the new run may already be listening in a pause of its own.
    if (gone()) return;
    recRef.current.cancel();
  };

  /* **Feedback**: an answered pause waits for the answer instead of counting
     itself out. Right (as Say judges a sentence: every word said, or a near
     miss of itself) is the right-answer cue and on; anything else, silence
     included, is the challenge again, FEEDBACK_TRIES times in all; then the
     answer, which the script says next either way. It listens in Russian and
     follows English, so a command is still heard; "answer" gives up at once. */
  const settle = (v) => { const done = pendingAnswer.current; pendingAnswer.current = null; if (done) done(v); };
  const canCheck = () => interRef.current && !voiceDown.current && appActive.current
    && stateRef.current === "playing" && !!recRef.current;
  const passes = (alts, target) => {
    const said = closestTranscript(alts, target) || (alts && alts[0]) || "";
    return sayPassed(compare(said, target).alignment, IX);
  };
  const hearAnswer = (gone) => {
    const got = new Promise((resolve) => { pendingAnswer.current = resolve; });
    heardText.current = "";
    recRef.current.listen(HEARS_ANSWER);
    // A recogniser that never answers must not hold the drive for ever.
    return Promise.race([got, waitMs(ANSWER_MAX_MS, gone).then(() => null)]);
  };
  const answerGap = async (sc, k, gone) => {
    setWaiting(true);
    try { await answerTries(sc, k, gone); } finally { setWaiting(false); }
  };
  const answerTries = async (sc, k, gone) => {
    const s = sc[k], asked = sc[k - 1];
    for (let n = 1; n <= FEEDBACK_TRIES; n++) {
      const got = await hearAnswer(gone);
      if (gone()) return;
      pendingAnswer.current = null;
      recRef.current.cancel();
      if (got && got.giveUp) return;
      if (got && passes(got.alts, s.answer)) {
        setHeard("Correct");
        cue("right");
        await waitMs(CUE_MS, gone);
        return;
      }
      if (n === FEEDBACK_TRIES || !canCheck()) return;
      setHeard(got ? "Try again" : "Once more");
      if (asked && asked.t === "en") await speakLine(asked.text, { lang: "en", rate: rateOf(speed.current) });
      else if (asked && asked.t === "ru") { await say(asked.text, { repeat: false, rate: rateOf(speed.current) }); await whenIdle(); }
      if (gone()) return;
    }
  };

  /* Whether a mark has been taken out of this drive: its own word or sentence,
     or the sentence it was working towards. */
  const isRemoved = (s) => removed.current.size > 0 && !s.focus
    && (removed.current.has(s.item.b || s.item.ru) || (!!s.of && removed.current.has(s.of)));

  const play = async (from) => {
    const mine = ++run.current;
    const gone = () => run.current !== mine;
    go("playing");
    let k = from;
    for (;;) {
      if (gone()) return;
      if (sleepRef.current && Date.now() >= sleepRef.current) { sleepOver(); return; }
      const sc = active();
      if (k >= sc.length) {
        // The end of what is playing: round again, back to the lesson, or done.
        if (loop.current || onceMore.current) { onceMore.current = false; k = at.current; continue; }
        if (focusRef.current) { leaveFocus(); k = markAt.current; continue; }
        finish(); return;
      }
      const s = sc[k];
      if (s.t === "mark" && isRemoved(s)) {
        // Taken out: on to the next mark that was not.
        k++;
        while (k < sc.length && !(sc[k].t === "mark" && !isRemoved(sc[k]))) k++;
        continue;
      }
      if (s.t === "mark") {
        // A new item is reached: a repeat or an "again" replays the one just finished instead.
        if (k !== at.current && (loop.current || onceMore.current)) { onceMore.current = false; k = at.current; continue; }
        at.current = k;
        if (!focusRef.current) markAt.current = k;
        show(k, true);
      } else if (s.t === "gap") {
        if (s.answer && canCheck()) await answerGap(sc, k, gone);
        else await gapWithEar(s.ms, gone);
      }
      else if (s.t === "en") { if (answerRef.current === "en") reveal(); await speakLine(s.text, { lang: "en", rate: rateOf(speed.current) }); }
      else if (s.t === "ru") {
        if (answerRef.current === "ru") reveal();
        await say(s.text, { repeat: false, rate: rateOf(speed.current) }); await whenIdle();
      }
      k++;
    }
  };

  // The next episode, once its script is built.
  useEffect(() => {
    if (chain.current && script.length) { chain.current = false; play(0); }
    // Nothing to go on to (every card's sentence set aside or mastered).
    else if (chain.current && ready && !script.length) { chain.current = false; go("done"); stopCarrier(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script]);

  const halt = () => { run.current++; stop(); if (recRef.current) recRef.current.cancel(); settle(null); };

  /* While paused by a press or by voice, the microphone stays open so
     "continue" can resume it; not from the lock screen, whose pause means the
     screen is off and no microphone would open. */
  const listenPaused = () => {
    if (!alive.current || !voice.current || voiceDown.current || !appActive.current
        || stateRef.current !== "paused" || !recRef.current) return;
    pausedListen.current = true;
    heardText.current = "";
    recRef.current.listen({ lang: LANG_EN });
  };
  const pause = (fromLock) => {
    halt();
    if (!fromLock) pauseCarrier();
    go("paused");
    if (!fromLock) setTimeout(listenPaused, RELISTEN_MS);
  };
  /* A tap on a key while the ear is open for the pause: the key wins, and
     the ear reopens afterwards if the drive is still paused. */
  const tap = (fn) => () => { if (recRef.current) recRef.current.cancel(); pausedListen.current = false; fn();
                              if (stateRef.current === "paused") setTimeout(listenPaused, RELISTEN_MS); };
  const start = async () => {
    if (stateRef.current === "paused") {
      pausedListen.current = false;
      if (recRef.current) recRef.current.cancel();
      resumeCarrier(); play(at.current); return;
    }
    setWhy(null);
    // The lock screen's own play/pause, while the phone is in a pocket.
    await startCarrier(SILENCE, "Drive", (playing) => {
      if (playing) play(at.current);
      else pause(true);
    });
    play(0);
  };
  const jump = (dir) => {
    const ms = marksOf(active());
    const k = ms.indexOf(at.current);
    const to = ms[Math.max(0, Math.min(ms.length - 1, k + dir))];
    if (to === undefined) return;
    halt();
    at.current = to;
    if (!focusRef.current) markAt.current = to;
    onceMore.current = false;
    if (stateRef.current === "playing") play(to);
    else { show(to); if (stateRef.current === "paused") setTimeout(listenPaused, RELISTEN_MS); }
  };
  const again = () => {
    markAt.current = 0; at.current = 0; focusRef.current = null; setFocus(null); setLoop(false);
    setNow(null); setWhy(null); start();
  };

  /* "again": the current item once more, then on. Playing, it replays at the
     item's end; paused, it plays now. */
  const onceAgain = () => {
    if (stateRef.current === "paused") { halt(); resumeCarrier(); play(at.current); return; }
    onceMore.current = true;
  };
  const setLoop = (on) => { loop.current = on; setLooping(on); };

  /* The word on screen, as the lexicon holds it. A sentence is no word. */
  const wordNow = () => {
    if (focusRef.current) return focusRef.current.entry;
    const s = active()[at.current];
    return s && s.item && typeof s.item.i === "number" ? L[s.item.i] : null;
  };
  const leaveFocus = () => { focusRef.current = null; setFocus(null); at.current = markAt.current; };

  /* The word's tables as a drive: "conjugate", "forms", or one tense or case.
     A word with nothing of the kind asked for is said so, and the lesson
     resumes where it was. */
  const enterFocus = async (kind, only) => {
    const entry = wordNow();
    const notVerb = kind === "conjugate" && entry && entry.p !== "verb";
    const tables = entry && !notVerb ? focusTables(entry, only) : [];
    if (!entry || !tables.length) {
      halt();
      const line = !entry ? "Not a word"
        : notVerb ? "Not a verb"
        : only ? `No ${FOCUS.find((f) => f.id === only).name.toLowerCase()} for this word`
        : "No forms for this word";
      setHeard(line);
      await speakLine(line, { lang: "en" });
      if (stateRef.current === "playing") play(at.current); else if (stateRef.current === "paused") listenPaused();
      return;
    }
    halt();
    setLoop(false);
    const sc = focusScript(entry, { prefs, only });
    focusRef.current = { script: sc, only: only || null, entry };
    setFocus({ only: only || null, choices: focusChoices(entry) });
    at.current = 0;
    if (stateRef.current === "paused") resumeCarrier();
    play(0);
  };

  /* "continue": out of the word's tables, repeat off, and on from where it was. */
  const carryOn = () => {
    setLoop(false);
    onceMore.current = false;
    if (focusRef.current) {
      halt();
      leaveFocus();
      if (stateRef.current === "paused") resumeCarrier();
      play(markAt.current);
      return;
    }
    if (stateRef.current === "paused") start();
  };

  /* Feedback on or off, by its key or by saying "feedback". The item under way
     starts over, so the change is heard at once. */
  const setFeedback = (on) => {
    interRef.current = on; setInterState(on);
    update((p) => ({ ...p, drivePrefs: { ...drivePrefs(p.drivePrefs), interactive: on } }));
    setHeard(on ? "Feedback on" : "Feedback off");
    if (stateRef.current === "playing") { halt(); play(at.current); }
  };
  const setSpeed = (id) => {
    speed.current = id;
    update((p) => ({ ...p, drivePrefs: { ...drivePrefs(p.drivePrefs), speed: id } }));
  };
  /* "remove": the word or sentence on screen is set aside as low priority
     (Study's own list, where it can be restored) and leaves this drive — a
     sentence with its words' prompts and its pieces. */
  const removeNow = () => {
    const s = active()[at.current];
    if (!s || !s.item || s.focus) return;
    const key = s.item.kind === "word" ? s.item.b || s.item.ru : s.of || s.item.ru;
    removed.current.add(key);
    update((p) => ({ ...p, lowPriority: { ...(p.lowPriority || {}), [key]: Date.now() } }));
    setHeard("Removed");
    if (stateRef.current === "playing") { halt(); play(at.current); } else jump(1);
  };
  /* The word on screen, as its full entry (the flashcard's More). */
  const openCard = () => {
    const w = wordNow();
    if (!w || !words) return;
    if (stateRef.current === "playing") pause(false);
    words.openFull({ w, key: w.b });
  };

  /* A command heard. The ear is put down first (the command is what it was
     for); whatever is still paused afterwards opens it again. */
  const obey = (c) => {
    const word = c.cmd === "focus" ? FOCUS.find((f) => f.id === c.id).name : COMMANDS.find((x) => x.id === c.cmd).say[0];
    setHeard(word[0].toUpperCase() + word.slice(1));
    if (recRef.current) recRef.current.cancel();
    pausedListen.current = false;
    switch (c.cmd) {
      case "repeat": setLoop(true); if (stateRef.current === "paused") { resumeCarrier(); play(at.current); } break;
      case "continue": carryOn(); break;
      case "back": jump(-1); break;
      case "next": jump(1); break;
      case "pause": if (stateRef.current === "playing") pause(false); break;
      case "play": if (stateRef.current === "paused") start(); break;
      case "again": onceAgain(); break;
      case "conjugate": enterFocus("conjugate"); break;
      case "forms": enterFocus("forms"); break;
      case "answer": settle({ giveUp: true }); break;
      case "remove": removeNow(); break;
      case "feedback": setFeedback(!interRef.current); break;
      case "slower": setSpeed("slower"); break;
      case "faster": setSpeed("normal"); break;
      case "focus": enterFocus("focus", c.id); break;
      default: break;
    }
    if (stateRef.current === "paused") setTimeout(listenPaused, RELISTEN_MS);
  };

  /* What the item on screen means, so its own English said into the pause is
     not taken for an order (core/drive.js parseCommand). */
  const meaning = () => { const s = active()[at.current]; return s && s.item ? `${s.item.en} ${s.item.ru}` : ""; };
  const onText = (text) => {
    heardText.current = text;
    const c = parseCommand(text, meaning());
    if (c) obey(c);
    return c;
  };
  const rec = useRecognizer({
    bias: COMMAND_WORDS,
    onLive: onText,
    onFinal: (text, _latency, alternatives) => {
      // An answer being waited for: a command acts, anything else is the answer.
      if (pendingAnswer.current) { if (!onText(text)) settle({ text, alts: alternatives && alternatives.length ? alternatives : [text] }); return; }
      // Paused and nothing commanded: keep the ear open.
      if (!onText(text) && pausedListen.current) setTimeout(listenPaused, RELISTEN_MS);
    },
    onQuiet: () => {
      if (pendingAnswer.current) { settle(null); return; }
      if (pausedListen.current) setTimeout(listenPaused, RELISTEN_MS);
    },
    onError: () => { pausedListen.current = false; settle(null); },
  });
  recRef.current = rec;
  /* The recogniser refusing — no English model, no microphone — ends voice
     for this sitting; the note says which and offers the model. */
  useEffect(() => { if (rec.block) voiceDown.current = true; }, [rec.block]);
  useEffect(() => {
    if (!heard) return undefined;
    const timer = setTimeout(() => setHeard(null), HEARD_MS);
    return () => clearTimeout(timer);
  }, [heard]);

  const toggleVoice = () => {
    const next = !prefs.voice;
    voice.current = next;
    if (!next && recRef.current) { recRef.current.cancel(); pausedListen.current = false; }
    update((p) => ({ ...p, drivePrefs: { ...drivePrefs(p.drivePrefs), voice: next } }));
    if (next && stateRef.current === "paused") listenPaused();
  };

  const setSleepMinutes = (min) => {
    setSleepPick(false);
    const end = min ? Date.now() + min * 60000 : null;
    sleepRef.current = end; setSleep(end);
  };

  // A pause from the headset, and a resume soon after it: "again".
  const remotePausedAt = useRef(0);
  const remotePause = () => { remotePausedAt.current = Date.now(); pause(false); };
  const remotePlay = () => {
    const again = Date.now() - remotePausedAt.current < REMOTE_AGAIN_MS;
    remotePausedAt.current = 0;
    if (again) onceAgain(); else start();
  };
  /* A headset's or a car's keys, on the big keys: its play/pause is the play
     key, its skip keys are Previous and Next (src/remote.js). The carrier's
     own lock-screen play/pause still works beside it. */
  useRemote(!!list, list ? (typeof id === "number" ? `Episode ${id}` : list.title) : "",
            state === "playing", {
    toggle: () => { if (stateRef.current === "playing") remotePause(); else remotePlay(); },
    play: () => { if (stateRef.current !== "playing") remotePlay(); },
    pause: () => { if (stateRef.current === "playing") remotePause(); },
    /* Three things a headset can send (a Sony XM4: double tap, swipe forward,
       swipe back), so they mean a little more here (the owner, 2026-11-30:
       "can the phone take more complex inputs"). Forward while Feedback is
       waiting gives the answer; otherwise it is Next. Paused and resumed from
       the headset inside REMOTE_AGAIN_MS is "again": this item once more
       (remotePlay). They work with the screen locked, which the voice
       commands do not. */
    forward: () => { if (pendingAnswer.current) settle({ giveUp: true }); else jump(1); },
    back: () => jump(-1),
  });

  if (!list) return <Screen><Muted testID="drive-empty">Nothing to play here yet.</Muted></Screen>;
  // What this drive held, for the rounds offered at its end: the cards (words,
  // and a sentence drive's sentences) and the words' rows.
  const drove = (() => {
    const cards = [], idxs = [];
    const word = (b, i) => { if (b && !cards.includes(b)) { cards.push(b); if (typeof i === "number" && L[i]) idxs.push(i); } };
    for (const g of list.groups || []) (g.items || []).forEach((it, k) => word(it.b, (g.idxs || [])[k]));
    for (const s of list.targets || []) { for (const w of s.words || []) word(w.b, w.i); if (s.ru && !cards.includes(s.ru)) cards.push(s.ru); }
    return { cards, idxs };
  })();
  const minutes = Math.max(1, Math.round(driveLength(script) / 60000));
  const playing = state === "playing";
  const heading = typeof id === "number" ? `Episode ${id} · ${list.title}`
    : list.sentences && !list.film && list.parts > 1 ? `${list.title} · ${list.part}` : list.title;
  const empty = !script.length;
  const micState = !prefs.voice || voiceDown.current || rec.block ? "off" : rec.phase === "listening" ? "listening" : "on";
  const sleepLeft = sleep ? Math.max(1, Math.ceil((sleep - Date.now()) / 60000)) : null;
  const blockNote = rec.block ? {
    text: rec.block.why === "model" && !inter ? "Voice needs English installed for offline recognition" : rec.block.text,
    action: rec.block.why === "model" && rec.block.canGet ? { label: "Get English", run: rec.getModel } : null,
  } : null;

  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, padding: 20, justifyContent: "space-between" }}>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text testID="drive-title" style={{ color: t.ink, fontSize: T.head, fontWeight: "700", flex: 1 }}>{heading}</Text>
            <Mic state={micState} onPress={toggleVoice} />
          </View>
          <Muted testID="drive-length">
            {now ? `${now.at + 1} of ${now.of}`
              : list.sentences ? `${list.targets.length} ${list.targets.length === 1 ? "sentence" : "sentences"} · about ${minutes} min`
              : `${groups.length} ${groups.length === 1 ? "group" : "groups"} · about ${minutes} min`}
          </Muted>
          {blockNote ? <MicNote testID="drive-voice-note" note={blockNote} /> : null}
        </View>

        {/* The part that gives way: the keys below keep their place and size
            whatever is shown here (RN's default flexShrink is 0, and a long
            list pushed the bottom row of keys off the screen). */}
        <View style={{ alignItems: "center", gap: 12, flexShrink: 1, overflow: "hidden", paddingVertical: 8 }}>
          {empty ? (
            <Muted testID="drive-empty">Nothing to play here yet.</Muted>
          ) : state === "done" ? (
            <>
              <Text testID="drive-done" style={{ color: t.ink, fontSize: T.title, fontWeight: "700" }}>Done</Text>
              {why === "sleep" ? <Muted testID="drive-slept">Sleep timer</Muted> : null}
            </>
          ) : now ? (
            <>
              {now.group ? <Text testID="drive-group" style={{ color: t.brand, fontSize: T.body, fontWeight: "700" }}>{now.group}</Text> : null}
              <Animated.View testID="drive-en-wrap" style={{ opacity: fades.en }}>
                <Text testID="drive-en" style={{ color: t.ink2, fontSize: T.title, textAlign: "center" }}>
                  {now.item.en}
                </Text>
              </Animated.View>
              <Animated.View testID="drive-ru-wrap" style={{ opacity: fades.ru }}>
                {/* Every word a link (the sheet, then More); touching one pauses the drive. */}
                <View onStartShouldSetResponderCapture={() => { if (stateRef.current === "playing") pause(false); return false; }}>
                  <Linked testID="drive-ru" text={now.item.ru} size={now.item.kind === "word" ? T.hero : T.title}
                          selectable={false} style={{ fontWeight: "700", textAlign: "center" }} />
                </View>
              </Animated.View>
            </>
          ) : list.sentences ? (
            <View testID="drive-targets" style={{ alignItems: "center", gap: 10 }}>
              <Muted style={{ textAlign: "center" }} numberOfLines={2}>{list.video}</Muted>
              {list.targets.map((s, k) => (
                <Text key={k} style={{ color: t.ink2, fontSize: T.body, textAlign: "center" }}>{s.ru}</Text>
              ))}
            </View>
          ) : (
            <View testID="drive-groups" style={{ alignItems: "center", gap: 6 }}>
              {groups.slice(0, GROUPS_SHOWN).map((g, k) => (
                <Text key={`${k}-${g.name}`} style={{ color: t.ink2, fontSize: T.body }}>{g.name}</Text>
              ))}
              {groups.length > GROUPS_SHOWN ? <Muted>{`+ ${groups.length - GROUPS_SHOWN} more`}</Muted> : null}
            </View>
          )}
          {/* What the ear heard, for a moment. */}
          <Muted testID="drive-heard" style={{ minHeight: 20, color: t.brand }}>{heard || " "}</Muted>
        </View>

        {empty ? null : state === "done" ? (
          <View style={{ alignItems: "center", gap: 10 }}>
            {list.videoId && navigation ? (
              <Btn testID="drive-watch" kind="pri" label="Watch the video"
                   onPress={() => navigation.navigate("Immerse", { screen: "VideoSummary", initial: false,
                                                               params: { videoId: list.videoId } })} />
            ) : null}
            <Btn testID="drive-again" kind={list.videoId ? "plain" : "pri"} label="Again" onPress={again} />
            {/* What was driven, checked: nothing in a drive is graded, so its
                words as flashcards or as questions is where it counts (the
                owner, 2026-11-30: "the option of doing flashcards or questions
                after the exercise to validate knowledge and increase mastery").
                Both are the app's own rounds, graded as they always are. */}
            {navigation && drove.cards.length ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Btn testID="drive-cards" kind="plain" label="Flashcards"
                     onPress={() => navigation.navigate("Study", { screen: "ListCards", initial: false,
                       params: { round: "list", words: drove.cards, title: list.title } })} />
                {drove.idxs.length >= 3 ? (
                  <Btn testID="drive-questions" kind="plain" label="Questions"
                       onPress={() => navigation.navigate("Recap", { words: drove.idxs, title: list.title })} />
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {/* With Feedback on the pause waits for an answer; this is the way
                past one you do not know (the owner, 2026-11-30: "a large button
                available that just reveals the answer… rather than sitting
                there waiting"). Always there while Feedback is on, so no key
                moves under a thumb; lit while the drive is waiting. */}
            {inter ? (
              <View style={{ flexDirection: "row" }}>
                <Key testID="drive-reveal" label="Reveal answer" size="big" on={waiting}
                     onPress={() => settle({ giveUp: true })} />
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10, alignItems: "stretch" }}>
              <Key testID="drive-back" hint="Previous" onPress={() => jump(-1)}>
                <Glyph d="M6 5h2v14H6zM20 5v14L9 12z" color={t.ink2} />
              </Key>
              {/* Night (drawn in Paper): the play key is the one filled key. */}
              <Key testID="drive-play" hint={playing ? "Pause" : "Play"} size="big" on={playing} primary={night}
                   onPress={playing ? () => pause(false) : start} style={{ flex: 1.6 }}>
                <Glyph d={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"} size={44}
                       color={night ? t.brandOn : playing ? t.brandInk : t.ink} />
              </Key>
              <Key testID="drive-next" hint="Next" onPress={() => jump(1)}>
                <Glyph d="M16 5h2v14h-2zM4 5v14l11-7z" color={t.ink2} />
              </Key>
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Key testID="drive-repeat" label="Repeat" on={looping} onPress={tap(() => setLoop(!looping))} />
              <Key testID="drive-once" label="Again" onPress={tap(onceAgain)} />
              <Key testID="drive-sleep" label={sleepLeft ? `Sleep ${sleepLeft}m` : "Sleep"} on={!!sleep}
                   onPress={() => setSleepPick(true)} />
              {/* Night: eleven keys were a wall. The three used while driving stay;
                  the rest are one press away, behind this one. */}
              {night ? <Key testID="drive-menu" label="More" on={inter} onPress={() => setMenu(true)} /> : null}
            </View>
            {night ? null : (
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Key testID="drive-feedback" label="Feedback" on={inter} onPress={tap(() => setFeedback(!inter))} />
              <Key testID="drive-commands" label="Commands" onPress={() => setCommandsOpen(true)} />
              <Key testID="drive-more" label="More" onPress={openCard} />
            </View>
            )}
            {focus ? (
              <>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Key testID="drive-continue" label="Continue" on onPress={tap(carryOn)} />
                </View>
                <View testID="drive-focus-choices" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {focus.choices.map((c) => (
                    <Key key={c.id} testID={`drive-focus-${c.id}`} label={c.name} on={focus.only === c.id}
                         onPress={tap(() => enterFocus("focus", c.id))} style={{ flexBasis: "30%", flexGrow: 1 }} />
                  ))}
                </View>
              </>
            ) : night ? null : (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Key testID="drive-conjugate" label="Conjugate" onPress={tap(() => enterFocus("conjugate"))} />
                <Key testID="drive-forms" label="Forms" onPress={tap(() => enterFocus("forms"))} />
              </View>
            )}
          </View>
        )}
      </View>
      {commandsOpen ? (
        <Sheet testID="drive-commands-sheet" title="Say a command" onClose={() => setCommandsOpen(false)} maxHeight="88%">
          <List>
            {COMMANDS.map((c) => (
              <Row key={c.id}><RowText title={`“${c.say[0][0].toUpperCase()}${c.say[0].slice(1)}”`} sub={c.does} /></Row>
            ))}
            <Row><RowText title="A tense or a case" sub="“Past”, “genitive”: drill just that" /></Row>
          </List>
        </Sheet>
      ) : null}
      {menu ? (
        <Bubble testID="drive-menu-sheet" title="More" onClose={() => setMenu(false)}>
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Key testID="drive-feedback" label="Feedback" on={inter} onPress={tap(() => setFeedback(!inter))} />
              <Key testID="drive-commands" label="Commands" onPress={() => { setMenu(false); setCommandsOpen(true); }} />
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Key testID="drive-conjugate" label="Conjugate" onPress={() => { setMenu(false); tap(() => enterFocus("conjugate"))(); }} />
              <Key testID="drive-forms" label="Forms" onPress={() => { setMenu(false); tap(() => enterFocus("forms"))(); }} />
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Key testID="drive-more" label="Word entry" onPress={() => { setMenu(false); openCard(); }} />
            </View>
          </View>
        </Bubble>
      ) : null}
      {sleepPick ? (
        <Bubble testID="drive-sleep-pick" title="Sleep" onClose={() => setSleepPick(false)}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {SLEEP_MINUTES.map((m) => (
              <Key key={m} testID={`drive-sleep-${m}`} label={`${m} min`} on={!!sleep && sleepLeft === m}
                   onPress={() => setSleepMinutes(m)} style={{ flexBasis: "30%", flexGrow: 1 }} />
            ))}
            <Key testID="drive-sleep-off" label="Off" on={!sleep} onPress={() => setSleepMinutes(0)}
                 style={{ flexBasis: "30%", flexGrow: 1 }} />
          </View>
        </Bubble>
      ) : null}
    </Screen>
  );
}
