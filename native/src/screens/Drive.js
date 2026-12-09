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
import { View, Pressable, AppState, Image, useWindowDimensions } from "react-native";
import Svg, { Path, Line } from "react-native-svg";
import { useSession } from "../session";
import { useTheme, type as T, radius, look, space } from "../theme";
import { Screen, Text, Muted, Btn, Sheet, SectionLabel, List,
         ToggleRow, Row, RowText, Thumb, Lift, Bubble, MicNote, OptionRow, SegmentTabs } from "../ui";
import { useHeaderOptions } from "../headermenu";
import { L, IX, SPEECH, STAGES, rankOf, videoLines, videoById, unitById, KNOWN_AT, isLowPriority, routePosition, DRIVE_SKIP, lessonWords, lessonCount, lessonGroups } from "../data";
import { Linked, useWords } from "../words";
import { FILMS, partsOf } from "../films";
import { short } from "../video";
import { troubleWords } from "../studycards";
import { say, speakLine, stop, whenIdle, hasRealAudio, hasRecording, warmClips, cue, startCarrier, pauseCarrier,
         resumeCarrier, stopCarrier, waitMs } from "../audio";
import { useRecognizer, LANG, LANG_EN, TRANSIENT } from "../speech";
import { compare, words as tokensOf } from "@core/compare";
import { drivePassed, soundsLike, closestTranscript, liveMarks } from "@core/speech";
import { useRemote, useOverLock } from "../remote";
import { useAbout } from "../about";
import { driveScript, sentenceDrive, digestible, DAILY, DRIVE_FRESH_DAYS, DRIVE_HEARD_KEPT, driveLength, drivePrefs, buildEpisodes, focusScript, focusTables,
         focusTableName, parseCommand, COMMANDS, FOCUS, COMMAND_WORDS, SLEEP_MINUTES,
         DRIVE_OPTIONS, DRIVE_RATES, REVIEW_GROUPS, FEEDBACK_TRIES, makeCourseDrives, directionChosen,
         sceneScript, recallScript, TASK_CUES, taskOf, answersFor } from "@core/drive";
import { cardFor, familiarity, applyGrade, reviewRows, schedulerOpts } from "@core/scheduler";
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
/* The course's words, for what a word prompt accepts (core/drive.js answersFor). */
let TAUGHT = null;
const taught = () => TAUGHT || (TAUGHT = [...new Set(STAGES.flatMap((s) => [s.core].concat(s.branches)).flatMap((u) => u.w || []))]);
const acceptsOf = (ru) => answersFor(ru, { lemmas: L, ix: IX, taught: taught() });
const plain = (s) => String(s || "").normalize("NFD").replace(/[̀́]/g, "").normalize("NFC");
const ANSWER_MAX_MS = 16000;              // one attempt, at the very most
const CUE_MS = 700;                       // the right-answer cue, before the answer is said
const CUE_SETTLE_MS = 300;                // the microphone handing the audio back, before the ding
const DRIVE_CUE_VOLUME = 1;               // heard over a car, not tucked under the language audio
export const DRIVE_KNOWN_STREAK = 3;      // first-try rights in a row before a word makes way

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
        const idxs = ws.filter((i) => L[i] && hasRecording(wordOf(i)) && firstSense(L[i]));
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
/* The course's drives, built once from the payload (core/drive.js
   makeCourseDrives): the lines a drive may use, the lesson and video drives,
   and the helpers the daily mix shares. The build tools build the same, so the
   English they buy is the English these drives speak. */
let DRIVES = null;
const course = () => DRIVES || (DRIVES = makeCourseDrives({
  stages: STAGES, speech: SPEECH, ix: IX, lemmas: L, skip: DRIVE_SKIP, lessonWords, lessonCount, has: hasRecording,
}));
const targetOf = (line) => course().targetOf(line);
const rarity = (ru) => course().rarity(ru);
const easier = (a, b) => course().easier(a, b);
const nearCopy = (a, b) => course().nearCopy(a, b);
// A speed id → the rate both languages play at; an old profile's unknown id is relaxed.
const rateOf = (id) => DRIVE_RATES[id] || DRIVE_RATES.relaxed;
export const driveLines = () => course().lines;

/* The segments a drive plays: a lesson's words then its sentences; anything
   else as it always was. One place, so the list's minutes and the player agree. */
export function scriptOf(list, groups, prefs) {
  if (!list) return [];
  if (list.scene) return sceneScript(list.targets);
  if (list.review) return recallScript(list.built, prefs);
  if (list.lesson) {
    return driveScript(list.groups, { ...prefs, sentences: false })
      .concat(list.targets.length ? sentenceDrive(list.targets, { ...prefs, has: hasRealAudio }) : []);
  }
  // A pool sentence's pieces may not be recorded: a piece without a clip is left out.
  return list.sentences ? sentenceDrive(list.targets, { ...prefs, has: hasRealAudio }) : driveScript(groups, prefs);
}

let SENTENCE_EPISODES = null;
export function sentenceEpisodes() {
  if (SENTENCE_EPISODES) return SENTENCE_EPISODES;
  const out = course().episodes.slice();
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

/* **Episodes as hubs** (the owner, 2026-12-02: "nest them to match and help
   prepare for a video or topic in immerse… That episode is a hub for
   learning"). A unit's words are cut from its goal video (§30bf), so a unit's
   drives are already that video's preparation: the hub is the video, its
   tracks the unit's lesson drives then the video's own lines, and the last
   stop is watching it. In route order, so the grid reads easiest first. */
const unitOfDrive = (id) => { const m = /^[lv]:(.+):\d+$/.exec(String(id)); return m ? m[1] : null; };
let HUBS = null;
export function hubs() {
  if (HUBS) return HUBS;
  const byUnit = new Map();
  for (const e of sentenceEpisodes()) {
    const unit = unitOfDrive(e.id);
    if (!unit) continue;
    if (!byUnit.has(unit)) {
      byUnit.set(unit, { unit, chapter: e.chapter, title: e.title, video: e.video, videoId: e.videoId, tracks: [] });
    }
    byUnit.get(unit).tracks.push(e);
  }
  /* The design's two bookends: the episode's own lines heard first, before
     anything is taught, and every sentence the tracks built asked once more
     before watching. Both only where there is something to play. */
  for (const h of byUnit.values()) {
    const base = { sentences: true, chapter: h.chapter, title: h.title, video: h.video, videoId: h.videoId, parts: 1, part: 1 };
    const scene = h.tracks.filter((e) => !e.lesson).flatMap((e) => e.targets);
    const built = h.tracks.map((e) => e.targets).filter((ts) => ts.length);
    if (scene.length) h.tracks.unshift({ ...base, id: `s:${h.unit}:1`, scene: true, targets: scene });
    const once = [...new Map(built.flat().map((s) => [s.ru, s])).values()];
    if (built.length > 1) h.tracks.push({ ...base, id: `r:${h.unit}:1`, review: true, built, targets: once });
  }
  return (HUBS = [...byUnit.values()]);
}
/* **For you** (the owner, 2026-12-03: "Recommend episodes based on the users
   familiarity with the words"). An episode's words are every word its tracks
   teach; a word counts as known at KNOWN_AT on its card. The episode to
   recommend is one the learner is partway into: about RECOMMEND_SWEET of its
   words known, so most of it lands and some is new, which is the zone input is
   learned from. Finished episodes are left out; ties go to the earlier on the
   route. Nothing is recommended to a learner who knows no words yet: the grid
   already starts where they should. */
export const RECOMMEND_SWEET = 0.6;
export const RECOMMEND_N = 3;
const HUB_WORDS = new Map();
export const hubWords = (h) => {
  if (!HUB_WORDS.has(h.unit)) {
    const all = new Set();
    for (const e of h.tracks) {
      for (const g of e.groups || []) for (const it of g.items) all.add(it.b);
      for (const s of e.targets || []) for (const w of s.words || []) if (w.b) all.add(w.b);
    }
    HUB_WORDS.set(h.unit, [...all]);
  }
  return HUB_WORDS.get(h.unit);
};
export function recommendHubs(st) {
  const seen = st.seen || {};
  const done = st.driveDone || {};
  const knownOf = (b) => !!seen[b] && (familiarity(cardFor(seen[b]), rankOf(b)) || 0) >= KNOWN_AT;
  const scored = hubs().map((h, order) => {
    const words = hubWords(h);
    const known = words.filter(knownOf).length;
    return { h, order, known, total: words.length, share: words.length ? known / words.length : 0 };
  });
  if (!scored.some((x) => x.known)) return [];
  return scored.filter((x) => x.total && !x.h.tracks.every((e) => done[e.id]))
    .sort((a, b) => Math.abs(a.share - RECOMMEND_SWEET) - Math.abs(b.share - RECOMMEND_SWEET) || a.order - b.order)
    .slice(0, RECOMMEND_N);
}

/* Every drive in the order a learner walks them: each episode's tracks, then
   the films. "Continue" and a drive running on into the next both read it. */
let ORDER = null;
export const driveOrder = () => ORDER
  || (ORDER = hubs().flatMap((h) => h.tracks).concat(sentenceEpisodes().filter((e) => e.film)));
export const hubOf = (unit) => hubs().find((h) => h.unit === unit) || null;
/* What the voice says as one drive ends: "Lesson complete." and, when another
   follows, "Next lesson:" and its topic — the episode's name too when the next
   track belongs to another episode. Group names joined by " · " on screen are
   read with a comma. */
export function lessonDone(was, next) {
  if (!next) return "Lesson complete.";
  const topic = typeof next.id === "number" ? next.title
    : (next.lesson || next.scene || next.review || /^v:/.test(String(next.id))) ? trackTitle(next) : next.video || next.title;
  const where = was && next.title && was.title !== next.title && typeof next.id !== "number" ? `${next.title}. ` : "";
  return `Lesson complete. Next lesson: ${where}${String(topic || "").replace(/\s·\s/g, ", ")}.`;
}
/* Said when "next lesson" skips ahead: the same naming, without claiming
   the one left was complete. */
export const nextLessonLine = (next) => lessonDone(null, next).replace(/^Lesson complete\. /, "");

// A YouTube title as a heading: before its " | " tail, and without emoji.
const plainTitle = (s) => short(s).replace(/[\uD83C-\uD83E][\uDC00-\uDFFF]|[☀-➿️]/g, "").replace(/\s+/g, " ").trim();
// A track's name on the hub: a lesson by its groups, the video's own lines last.
export const trackTitle = (e) => (e.scene ? "Hear the scene" : e.review ? "Everything once more"
  : e.lesson ? (e.name || `Lesson ${e.part}`)
  : e.parts > 1 ? `The episode's lines · ${e.part}` : "The episode's lines");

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
  if (/^[lvfsr]:/.test(String(id))) return driveOrder().find((e) => e.id === id) || null;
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
  const streak = st.driveKnown || {};
  const gone = (key) => !!key && (isLowPriority(st, key)
    || (skipMastered && (streak[key] || 0) >= DRIVE_KNOWN_STREAK)
    || (skipMastered && !!seen[key] && (familiarity(cardFor(seen[key]), rankOf(key)) || 0) >= WELL_LEARNED));
  const out = { ...list };
  if (list.targets) {
    out.targets = list.targets.filter((s) => !gone(s.ru))
      .map((s) => ({ ...s, words: (s.words || []).filter((w) => w.want || !gone(w.b)) }));
    if (list.built) out.built = list.built.map((ts) => ts.filter((s) => !gone(s.ru)));
    // A lesson drive has its words as well; anything else with targets is sentences alone.
    if (!list.lesson) return out;
  }
  /* A word that made way is replaced by another of its theme: first from the
     group of the same name in its unit, then from the unit's other groups;
     words met but not held before ones never met, commoner before rarer. A
     replacement has a recording and a meaning, and is in no group already. */
  const have = new Set((list.groups || []).flatMap((g) => g.items.map((it) => it.b)));
  const lessonUnit = list.lesson ? unitOfDrive(list.id) : null;
  out.groups = (list.groups || []).map((g) => {
    const items = g.items.filter((it) => !gone(it.b));
    const idxs = (g.idxs || []).filter((i) => L[i] && !gone(L[i].b));
    const lost = g.items.length - items.length;
    // A word episode's group carries its unit; a lesson drive's is the drive's own.
    const u = !lost || !skipMastered ? null : g.unit && typeof g.unit === "object" ? g.unit : unitById(lessonUnit);
    if (u) {
      const named = (u.gr || []).filter(([name]) => name === g.name).flatMap(([, , ws]) => ws);
      const rest = (u.gr || []).filter(([name]) => name !== g.name).flatMap(([, , ws]) => ws);
      const fits = (i) => L[i] && !have.has(L[i].b) && !gone(L[i].b) && firstSense(L[i]) && hasRecording(wordOf(i));
      const rank = (i) => (seen[L[i].b] ? 0 : 1);
      const pick = [...new Set(named.filter(fits).sort((a, b) => rank(a) - rank(b) || a - b)
        .concat(rest.filter(fits).sort((a, b) => rank(a) - rank(b) || a - b)))].slice(0, lost);
      for (const i of pick) { have.add(L[i].b); items.push({ ...itemOf(i), swapped: true }); idxs.push(i); }
    }
    return { ...g, items, idxs };
  }).filter((g) => g.items.length);
  return out;
}

const withSentences = (groups) =>
  groups.map((g) => ({ ...g, sentences: g.sentences || sentencesFor(g.unit, g.idxs) }));

/* One list: the three choices as rows opening their options (ui.js
   OptionRow), the switches under them. */
function DriveOptions({ prefs, onChange, onClose }) {
  const o = drivePrefs(prefs);
  const set = (k) => (v) => onChange({ ...o, [k]: v });
  const rows = [
    ["Direction", "direction", DRIVE_OPTIONS.direction],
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
const DOT_MAX = 9;                   // stops drawn as dots; more, as segments of a bar
const minutesOf = (groups, prefs) => {
  const ms = driveLength(driveScript(groups, { ...prefs, sentences: false }))
    + (prefs.sentences ? groups.length * SENTENCES_PER_GROUP * SENTENCE_MS : 0);
  return Math.max(1, Math.round(ms / 60000));
};

/* The drawings the hub screens use: an episode's cover, a round action, the
   step on a hub's line of tracks. */
const ICONS = {
  today: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4",
  resume: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M10 8l6 4-6 4z",
  review: "M4 12a8 8 0 1 0 3-6.2M4 4v5h5",
  swap: "M7 7h12l-3-3M17 17H5l3 3",
  tv: "M3 5h18v12H3zM8 21h8",
  play: "M8 5l11 7-11 7z",
  check: "M5 12l5 5 9-10",
};
function Icon({ name, size = 22, color, fill }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={ICONS[name]} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"
            fill={fill ? color : "none"} />
    </Svg>
  );
}

/* The episode's own YouTube thumbnail, cut square like podcast art (fetched
   from YouTube, nothing stored, as Immerse does). Offline, the hub's name on
   the surface. `badge`: "done" a tick, a number the tracks left. */
const thumbUrl = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
function Cover({ hub, size, badge, current, testID }) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const r = Math.round(size / 9);
  return (
    <View testID={testID} style={{ width: size, height: size }}>
      <View style={{ width: size, height: size, borderRadius: r, overflow: "hidden", backgroundColor: t.surface2,
                     borderWidth: current ? 3 : 0, borderColor: t.brand }}>
        {hub.videoId && !failed ? (
          <Image source={{ uri: thumbUrl(hub.videoId) }} onError={() => setFailed(true)} resizeMode="cover"
                 style={{ width: "100%", height: "100%" }} accessibilityIgnoresInvertColors />
        ) : (
          <View style={{ flex: 1, padding: 10, justifyContent: "flex-end" }}>
            <Text numberOfLines={3} style={{ fontSize: Math.max(12, Math.round(size / 8)), fontWeight: "700" }}>{hub.title}</Text>
          </View>
        )}
      </View>
      {badge ? (
        <View testID={`${testID}-badge`} style={{ position: "absolute", top: -6, right: -6, minWidth: 24, height: 24, borderRadius: 12,
                       paddingHorizontal: 6, alignItems: "center", justifyContent: "center",
                       backgroundColor: badge === "done" ? t.good : t.brand }}>
          {badge === "done" ? <Icon name="check" size={14} color={t.goodOn} />
            : <Text style={{ fontSize: 12, fontWeight: "700", color: t.brandOn }}>{badge}</Text>}
        </View>
      ) : null}
    </View>
  );
}

/* A sentence being said, each word in the colour of how it went (core/speech.js
   liveMarks): green said, amber a near miss that still passes, red missed or
   wrong, the ink of the page not reached yet. Punctuation stays with its word. */
const MARK_NAME = { ok: "said", near: "nearly", miss: "missed" };
function SaidWords({ target, marks, size }) {
  const t = useTheme();
  const tone = { ok: t.good, near: t.warn, miss: t.bad };
  let k = 0;
  const pieces = String(target).split(/\s+/).filter(Boolean).map((tok) => {
    const n = tokensOf(tok).length;
    const mark = n ? marks[k] : null;
    k += n;
    return { tok, mark };
  });
  return (
    <View testID="drive-said" accessible
          accessibilityLabel={pieces.map((p) => (p.mark ? `${p.tok} ${MARK_NAME[p.mark]}` : p.tok)).join(", ")}
          style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 8 }}>
      {pieces.map((p, i) => (
        <Text key={i} testID={`drive-said-${i}-${p.mark || "wait"}`}
              style={{ fontSize: size, fontWeight: "700", lineHeight: size * 1.3, color: p.mark ? tone[p.mark] : t.ink }}>
          {p.tok}
        </Text>
      ))}
    </View>
  );
}

function RoundAction({ icon, label, onPress, on, testID }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={label}
               accessibilityState={{ disabled: !onPress }}
               style={({ pressed }) => ({ alignItems: "center", gap: 8, flex: 1, opacity: !onPress ? 0.4 : pressed ? 0.7 : 1 })}>
      <View style={{ width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center",
                     backgroundColor: on ? t.brandBg : t.surface2 }}>
        <Icon name={icon} size={24} color={on ? t.brand : t.ink} />
      </View>
      <Text numberOfLines={1} style={{ fontSize: T.small, fontWeight: "600", color: t.ink2 }}>{label}</Text>
    </Pressable>
  );
}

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
  // The word drives are behind Review now, not a tab beside the episodes.
  const tab = at.tab === "words" ? "words" : "sentences";
  const hub = at.hub ? hubOf(at.hub) : null;
  const { width } = useWindowDimensions();
  const sents = useMemo(() => driveOrder(), []);
  const sentMinutes = useMemo(
    () => Object.fromEntries(sents.map((e) => [e.id, Math.max(1, Math.round(driveLength(scriptOf(e, [], prefs)) / 60000))])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sents, prefsKey]);
  // Worked out after the list has drawn: it scans every sentence once.
  const [hasMine, setHasMine] = useState(false);
  const [forYou, setForYou] = useState([]);
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setTimeout(() => { setHasMine(personalTargets(st).length > 0); setForYou(recommendHubs(st)); }, 60);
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
    const title = chapter ? `Chapter ${chapter}` : film ? (FILMS[film] || {}).title
      : hub ? "Episode" : tab === "words" ? "Review" : null;
    if (title && navigation.setOptions) navigation.setOptions({ title });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, film, at.hub, tab]);
  const into = (params) => (navigation.push || navigation.navigate)("Drive", { tab, ...params });
  /* A chapter's drives as stops on a line (the owner, 2026-12-01: "rather than
     words, try and use symbols… little dots connected like the metro where a
     green dot is complete, orange is in progress, red is not complete"). The
     words are kept for a screen reader. "Not complete" is grey since
     2026-12-02: he left the choice to judgement, and red beside thirty stops
     read as thirty errors. */
  const stops = (list, next) => {
    const n = list.filter((e) => done[e.id]).length;
    /* A chapter of lesson drives is thirty stops and more, which ran off the
       screen as dots: past DOT_MAX they are segments of one thin bar, the same
       colours, so the line still reads as stops along a route. */
    if (list.length > DOT_MAX) {
      return (
        <View testID="drive-stops" accessible accessibilityLabel={`${n} of ${list.length} done`}
              style={{ flexDirection: "row", alignItems: "center", marginTop: 10, gap: 3 }}>
          {list.map((e) => {
            const state = done[e.id] ? "done" : e.id === next ? "next" : "todo";
            const hue = state === "done" ? t.good : state === "next" ? t.warn : t.surface3;
            return <View key={e.id} testID={`drive-stop-${state}`} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: hue }} />;
          })}
        </View>
      );
    }
    return (
      <View testID="drive-stops" accessible accessibilityLabel={`${n} of ${list.length} done`}
            style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
        {list.map((e, k) => {
          const state = done[e.id] ? "done" : e.id === next ? "next" : "todo";
          const hue = state === "done" ? t.good : state === "next" ? t.warn : t.surface3;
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
  const rowSub = (e) => (e.lesson
    ? [e.name, plural(e.words, "word"), e.targets.length ? plural(e.targets.length, "sentence") : "", `${sentMinutes[e.id]} min`].filter(Boolean).join(" · ")
    : `${plural(e.targets.length, "sentence")} · ${sentMinutes[e.id]} min`);
  const sentRow = (e, title) => (
    <Row key={e.id} testID={`drive-sentences-${e.id}`} onPress={() => open(e.id)}>
      <Thumb n={e.part} done={!!done[e.id]} tone={e.id === sentNext ? "brand" : undefined} />
      <RowText title={title} sub={rowSub(e)} />
    </Row>
  );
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

  const setDirection = (id) => update((p) => ({ ...p, drivePrefs: { ...drivePrefs(p.drivePrefs), direction: id } }));

  /* One episode, the hub (the design canvas's "An episode's tracks"): its
     cover, Continue and Watch, the direction, and its tracks on one line, done
     ones lit, the next one marked, the episode itself the last stop. */
  if (hub) {
    const tracks = hub.tracks;
    const next = tracks.find((e) => !done[e.id]) || tracks[0];
    const total = tracks.reduce((s, e) => s + (sentMinutes[e.id] || 0), 0);
    const words = tracks.reduce((s, e) => s + (e.words || 0), 0);
    const v = hub.videoId ? videoById(hub.videoId) : null;
    const watch = () => hub.videoId && navigation.navigate("Immerse", { screen: "VideoSummary", initial: false,
                                                                         params: { videoId: hub.videoId } });
    const Step = ({ state, n, children, last, onPress, testID, label }) => {
      const lit = state === "done";
      return (
        <View style={{ flexDirection: "row", gap: 14 }}>
          <View style={{ width: 28, alignItems: "center" }}>
            <View testID={`${testID}-${state}`}
                  style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center",
                           backgroundColor: lit ? t.good : state === "next" ? t.brand : state === "watch" ? t.brandBg : t.surface3 }}>
              {lit ? <Icon name="check" size={16} color={t.goodOn} />
                : state === "watch" ? <Icon name="tv" size={16} color={t.brand} />
                : <Text style={{ fontSize: T.small, fontWeight: "700", color: state === "next" ? t.brandOn : t.ink2 }}>{n}</Text>}
            </View>
            {last ? null : <View style={{ width: 2, flex: 1, marginVertical: 4, backgroundColor: lit ? t.good : t.surface3 }} />}
          </View>
          <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
                     style={({ pressed }) => ({ flex: 1, paddingBottom: last ? 0 : 18, paddingTop: 2, opacity: pressed ? 0.7 : 1 })}>
            {children}
          </Pressable>
        </View>
      );
    };
    return (
      <Screen>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-end" }}>
          <Cover hub={hub} size={112} testID="drive-hub-cover" />
          <View style={{ flex: 1, gap: 6 }}>
            {v && v.ch ? <Text numberOfLines={1} style={{ fontSize: T.small, fontWeight: "700", color: t.brandInk }}>
              {[v.ch, v.cefr].filter(Boolean).join(" · ")}</Text> : null}
            <Text testID="drive-hub-title" numberOfLines={3} style={{ fontSize: T.head + 2, fontWeight: "700", lineHeight: 26 }}>
              {hub.video ? plainTitle(hub.video) : hub.title}</Text>
            <Muted style={{ fontSize: T.small }}>
              {[plural(tracks.length, "track"), `${total} min`, words ? plural(words, "word") : ""].filter(Boolean).join(" · ")}</Muted>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
          <Btn testID="drive-hub-continue" kind="pri" style={{ flex: 1 }}
               label={tracks.every((e) => done[e.id]) ? "Play from the start" : `Continue · track ${tracks.indexOf(next) + 1}`}
               onPress={() => open(next.id)} />
          {hub.videoId ? <Btn testID="drive-hub-watch" kind="plain" label="Watch" onPress={watch} /> : null}
        </View>
        <View style={{ marginTop: 14 }}>
          <SegmentTabs testID="drive-hub-direction" value={directionChosen(st.drivePrefs) ? prefs.direction : null}
                       onPick={setDirection} options={DRIVE_OPTIONS.direction} />
        </View>
        <View style={{ marginTop: 22 }}>
          {tracks.map((e, k) => (
            <Step key={e.id} testID={`drive-track-${e.id}`} n={k + 1} label={trackTitle(e)}
                  state={done[e.id] ? "done" : e.id === next.id ? "next" : "todo"} onPress={() => open(e.id)}>
              <Text style={{ fontSize: T.body, fontWeight: "600" }}>{trackTitle(e)}</Text>
              <Muted style={{ fontSize: T.small, marginTop: 3 }}>
                {[e.lesson ? `Lesson ${e.part}` : null, e.lesson && e.words ? plural(e.words, "word") : null,
                  e.targets.length ? plural(e.targets.length, "sentence") : null, `${sentMinutes[e.id]} min`].filter(Boolean).join(" · ")}
              </Muted>
            </Step>
          ))}
          {hub.videoId ? (
            <Step testID="drive-track-watch" state="watch" last label="Watch the episode" onPress={watch}>
              <Text style={{ fontSize: T.body, fontWeight: "700", color: t.brandInk }}>Watch the episode</Text>
            </Step>
          ) : null}
        </View>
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

  /* The library (the design canvas's "Library", approved 2026-12-02): four
     round actions — today's mix, carry on, review, the direction — then the
     episodes as covers, three across, easiest first, and the films. */
  if (tab === "sentences") {
    const nextUp = sents.find((e) => e.id === sentNext);
    const films = Object.keys(FILMS).filter((fid) => sents.some((e) => e.film === fid));
    const all = hubs();
    const nextHub = nextUp ? unitOfDrive(nextUp.id) : null;
    const cols = 3, gap = 12;
    const size = Math.floor((Math.min(width, 560) - 2 * space.pad - (cols - 1) * gap) / cols);
    const badgeOf = (tracks) => {
      const left = tracks.filter((e) => !done[e.id]).length;
      return !left ? "done" : left < tracks.length ? String(left) : null;
    };
    const dir = directionChosen(st.drivePrefs) ? prefs.direction : null;
    const tile = (key, hub, onPress, badge, current, testID, caption) => (
      <Pressable key={key} testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={hub.title}
                 style={({ pressed }) => ({ width: size, gap: 6, opacity: pressed ? 0.75 : 1 })}>
        <Cover hub={hub} size={size} badge={badge} current={current} testID={`${testID}-cover`} />
        <Text numberOfLines={2} style={{ fontSize: T.small, color: t.ink2, lineHeight: 17 }}>{hub.title}</Text>
        {caption ? <Muted testID={`${testID}-known`} style={{ fontSize: T.tiny + 1, marginTop: -4 }}>{caption}</Muted> : null}
      </Pressable>
    );
    return (
      <Screen>
        <View style={{ flexDirection: "row", marginTop: 4 }}>
          <RoundAction testID="drive-mine" icon="today" label="Today" onPress={hasMine ? () => open("mine") : undefined} />
          <RoundAction testID="drive-resume" icon="resume" label="Continue" onPress={nextUp ? () => open(nextUp.id) : undefined} />
          <RoundAction testID="drive-review" icon="review" label="Review" onPress={() => into({ tab: "words" })} />
          <RoundAction testID="drive-direction" icon="swap" on={!!dir}
                       label={dir === "hear" ? "RU → EN" : dir === "say" ? "EN → RU" : "Direction"}
                       onPress={() => setDirection(dir === "say" ? "hear" : "say")} />
        </View>
        {forYou.length ? (
          <>
            <SectionLabel gap>For you</SectionLabel>
            <View testID="drive-for-you" style={{ flexDirection: "row", columnGap: gap, marginTop: 4 }}>
              {forYou.map((x) => tile(`fy-${x.h.unit}`, x.h, () => into({ hub: x.h.unit }), badgeOf(x.h.tracks), false,
                                      `drive-for-you-${x.h.unit}`, `${x.known} of ${x.total} words known`))}
            </View>
          </>
        ) : null}
        <SectionLabel gap>Episodes</SectionLabel>
        <View testID="drive-hubs" style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 18, marginTop: 4 }}>
          {all.map((h) => tile(h.unit, h, () => into({ hub: h.unit }), badgeOf(h.tracks), h.unit === nextHub, `drive-hub-${h.unit}`))}
        </View>
        {films.length ? (
          <>
            <SectionLabel gap>Films</SectionLabel>
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 18, marginTop: 4 }}>
              {films.map((fid) => {
                const mine = sents.filter((e) => e.film === fid);
                const f = { title: FILMS[fid].title, videoId: mine[0] && mine[0].videoId };
                return tile(fid, f, () => into({ film: fid }), badgeOf(mine), false, `drive-film-${fid}`);
              })}
            </View>
          </>
        ) : null}
        {options}
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ marginTop: 4 }}><List>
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

/* `tall`: a height of its own (Night's player: the transport keys tall, the
   row under them short). */
function Key({ label, on, onPress, testID, style, size = "normal", children, hint, primary, tall }) {
  const t = useTheme();
  const big = size === "big";
  const small = tall && tall < 64;
  return (
    <Lift testID={testID} onPress={onPress} label={hint} state={on === undefined ? undefined : { selected: !!on }}
          edge={primary ? t.brandDim : on ? t.brandDim : t.surface3}
          fill={primary ? t.brand : on ? t.brandBg : t.surface2}
          border={primary ? t.brand : on ? t.brand : t.line} r={radius.lg} bw={1} style={[{ flex: 1 }, style]}>
      <View style={{ minHeight: tall || (big ? 96 : 68), alignItems: "center", justifyContent: "center",
                     paddingHorizontal: 8, gap: 4 }}>
        {children}
        {label ? (
          <Text selectable={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                style={{ color: on ? t.brandInk : t.ink, fontSize: small ? 15 : big ? T.title : T.head,
                         fontWeight: small ? "600" : "700", textAlign: "center" }}>{label}</Text>
        ) : null}
      </View>
    </Lift>
  );
}

/* A key that is only its word: the line of lesser actions under Night's three
   tall keys. 52 high, so it is still a thumb's target; lit in the brand ink
   when what it opens is in force. */
function QuietKey({ testID, label, onPress, on }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
               accessibilityState={on === undefined ? undefined : { selected: !!on }} onPress={onPress}
               style={({ pressed }) => ({ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center",
                                          borderRadius: radius.md, backgroundColor: pressed ? t.surface2 : "transparent" })}>
      <Text selectable={false} numberOfLines={1}
            style={{ color: on ? t.brandInk : t.ink2, fontSize: 16, fontWeight: "600" }}>{label}</Text>
    </Pressable>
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
  // The state as it is now, for a grade given inside the long-running play loop.
  const stNow = useRef(st);
  stNow.current = st;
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
  // A lesson drive's groups carry no sentences of their own: its sentences are built up after.
  const groups = useMemo(() => (!list || !list.groups ? [] : list.lesson ? list.groups : withSentences(list.groups)), [list]);
  const script = useMemo(() => scriptOf(list, groups, prefs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, groups, JSON.stringify(prefs)]);
  // The packs this drive's recordings are in, asked for as it opens.
  useEffect(() => { warmClips(script.filter((x) => x.t === "ru").map((x) => x.text)); }, [script]);
  const [state, setState] = useState("idle");          // idle | playing | paused | done
  const stateRef = useRef("idle");
  const go = (s) => { stateRef.current = s; setState(s); };
  const [now, setNow] = useState(null);                // { item, group, at, of }
  /* The answer is on screen with the prompt (the owner, 2026-12-02: "rather
     than the delay before revealing the correct answer in drive, just make it
     immediate so it reveals with the question"). It faded in when said from
     2026-11-30; that is gone, not switched off. */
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

  const show = (k) => {
    const sc = active();
    const s = sc[k];
    const ms = marksOf(sc);
    const gs = live.current.groups;
    const group = s.focus ? (focusRef.current ? focusRef.current.entry.w || focusRef.current.entry.b : "")
      : s.label ? s.label : gs[s.group] ? gs[s.group].name : "";
    setNow({ item: s.item, group, at: ms.indexOf(k), of: ms.length, task: TASK_CUES[taskOf(s)] });
    setSaid(null);
  };
  /* What the ear is hearing of a spoken sentence, word by word (core/speech.js
     liveMarks): `target` the sentence asked for, `text` the hearing so far,
     `final` once the attempt is over. Only for a sentence; a single word has
     Correct and the cue. */
  const [said, setSaid] = useState(null);
  const saidFor = useRef(null);
  /* What a report from here is about (about.js): the item on screen and where
     it sits. A report reading "the voice says школу but the text says школ"
     (the owner, 2026-12-04) arrived with nothing but the screen's name, and
     could not be traced. */
  useAbout(now && now.item ? {
    kind: "drive", word: now.item.ru, answer: now.item.en, ask: now.task || now.group || "",
    step: `${now.at + 1} of ${now.of}`, list: list && (list.title || list.name) || "",
  } : null);

  /* `skipped`: "next lesson", said or pressed, ends this one unfinished: it is
     not marked done, and the next one starts whatever "Next episode" says. */
  const finish = (skipped = false) => {
    const mine = live.current.list;
    const episode = typeof id === "number" || !!(mine && mine.sentences);
    /* What was driven today, so tomorrow's drive is not today's (personalTargets). */
    const said = mine && mine.targets ? mine.targets.map((s) => s.ru) : [];
    if (!skipped) update((p) => {
      const heard = { ...(p.driveHeard || {}) };
      for (const ru of said) heard[ru] = today();
      const kept = Object.entries(heard).sort((a, b) => b[1] - a[1]).slice(0, DRIVE_HEARD_KEPT);
      return { ...p, driveHeard: Object.fromEntries(kept),
               driveDone: episode ? { ...(p.driveDone || {}), [id]: today() } : (p.driveDone || {}) };
    });
    // The next one: the next number, or the next sentence drive of the same
    // video or film (a drive towards one video does not run on into another).
    const onward = prefs.next || skipped;
    let next = null;
    if (onward && typeof id === "number") next = episodes().some((e) => e.id === id + 1) ? id + 1 : null;
    else if (onward && mine && mine.sentences) {
      const all = driveOrder();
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
      announce.current = skipped ? nextLessonLine(playlistOf(st, next)) : lessonDone(mine, playlistOf(st, next));
      chain.current = true;
      markAt.current = 0; at.current = 0;
      setNow(null);
      setId(next);                                     // the effect below plays it
      return;
    }
    if (skipped) {
      // Nothing after this one: say so and carry on where it was.
      setHeard("Last lesson");
      speakLine("This is the last lesson.", { lang: "en", rate: rateOf(speed.current) })
        .then(() => { if (alive.current && stateRef.current === "playing") play(at.current); });
      return;
    }
    speakLine(lessonDone(mine, null), { lang: "en", rate: rateOf(speed.current) });
    go("done");
    stopCarrier();
  };
  /* "next lesson": straight on to the next drive, this one left unfinished. */
  const nextLesson = () => {
    halt();
    if (stateRef.current === "paused") resumeCarrier();
    go("playing");
    finish(true);
  };
  /* Said between one drive and the next (the owner, 2026-12-03: "When a lesson
     is complete make sure the voice announced lesson complete, next lesson and
     then the topic of that lesson"): heard with the screen off, so the topic
     is spoken, not only shown. */
  const announce = useRef(null);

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
  /* Right when any hearing passes as any accepted answer: the word, a taught
     word with the same English, an aspect partner (acceptsOf). */
  const passes = (alts, target) => acceptsOf(target).some((want) => {
    const said = closestTranscript(alts, want) || (alts && alts[0]) || "";
    if (drivePassed(compare(said, want).alignment, IX)) return true;
    // One word heard as two («жи ли» for «жили»): the hearing run together.
    return !/\s/.test(want.trim()) && (alts || []).some((a) => soundsLike(String(a).replace(/[\s-]+/g, ""), want));
  });
  const hearAnswer = (gone, target) => {
    const got = new Promise((resolve) => { pendingAnswer.current = resolve; });
    heardText.current = "";
    const sentence = tokensOf(target || "").length > 1;
    saidFor.current = sentence ? target : null;
    setSaid(sentence ? { target, text: "", final: false } : null);
    /* The engine told what to expect: the answers, then the commands (the
       owner, 2026-12-04: «искать» "doesn't seem to recognize sometimes"). */
    recRef.current.listen({ ...HEARS_ANSWER, bias: acceptsOf(target).map(plain).concat(COMMAND_WORDS) });
    // A recogniser that never answers must not hold the drive for ever.
    return Promise.race([got, waitMs(ANSWER_MAX_MS, gone).then(() => null)]);
  };
  const answerGap = async (sc, k, gone) => {
    setWaiting(true);
    try { await answerTries(sc, k, gone); } finally { setWaiting(false); }
  };
  const answerTries = async (sc, k, gone) => {
    const s = sc[k], asked = sc[k - 1];
    const mark = sc[at.current];
    for (let n = 1; n <= FEEDBACK_TRIES; n++) {
      const got = await hearAnswer(gone, s.answer);
      if (gone()) return;
      pendingAnswer.current = null;
      recRef.current.cancel();
      // The attempt is over: its words marked against the hearing the verdict uses.
      if (saidFor.current) {
        const best = got && got.alts ? closestTranscript(got.alts, s.answer) || got.alts[0] || "" : "";
        if (got && !got.giveUp) setSaid({ target: s.answer, text: best, final: true });
        saidFor.current = null;
      }
      if (got && got.giveUp) { noteFirstTry(mark, false); return; }
      if (got && passes(got.alts, s.answer)) {
        gradeDrive(mark, n === 1 ? 3 : 2);
        const known = n === 1 && noteFirstTry(mark, true);
        setHeard(known ? "Known · moving on" : "Correct");
        // The microphone hands the audio back first, or the ding is swallowed
        // by the route switching from voice to playback.
        await waitMs(CUE_SETTLE_MS, gone);
        if (gone()) return;
        cue("right", DRIVE_CUE_VOLUME);
        await waitMs(CUE_MS, gone);
        return;
      }
      if (n === 1) noteFirstTry(mark, false);
      if (n === FEEDBACK_TRIES || !canCheck()) return;
      setHeard(got ? "Try again" : "Once more");
      // A miss is heard, not only shown: the driver is not looking (2026-12-09).
      if (got) {
        await waitMs(CUE_SETTLE_MS, gone);
        if (gone()) return;
        cue("wrong", DRIVE_CUE_VOLUME * 0.6);
        await waitMs(CUE_MS, gone);
        if (gone()) return;
      }
      if (asked && asked.t === "en") await speakLine(asked.text, { lang: "en", rate: rateOf(speed.current) });
      else if (asked && asked.t === "ru") { await say(asked.text, { repeat: false, rate: rateOf(speed.current) }); await whenIdle(); }
      if (gone()) return;
    }
  };

  /* **A word answered right, again and again, makes way** (the owner,
     2026-12-03: "Adjust to different words if the user is consistently
     getting a word correct. The words should still be related to the
     theme"). Each first-try answer moves the item's streak in
     `st.driveKnown`; a miss resets it. At DRIVE_KNOWN_STREAK the item's
     remaining prompts in this drive are skipped, and the next time a drive is
     built it is swapped for another word of the same unit (`trimmed`). Only
     with "Skip what I know well" on; a built piece of a sentence is not
     counted, since saying back what was just said is not recall. */
  /* **A word answered right in a drive counts** (the owner, 2026-12-04: "If a
     reader is consistently getting the answer correct, then their score in
     that word… increases. The higher the score, the less likely they are to
     encounter that word and the more time between"). A word heard right with
     Feedback on is graded like a flashcard: Good on the first try, Hard after
     a retry, on the card and on the skill the prompt asked (English → Russian
     when saying it, Russian → English when understanding it). The schedule
     then spaces it as it spaces every card. A miss grades nothing: a car is
     loud and a recogniser that missed a word has said nothing about the
     learner. Never a piece of a sentence said back, an example, or a table. */
  const gradeDrive = (mark, grade) => {
    if (!mark || mark.t !== "mark" || !mark.item || mark.item.kind !== "word" || !mark.item.b
        || mark.build || mark.preview || mark.focus) return;
    const word = mark.item.b;
    const direction = mark.hear ? "listen" : "produce";
    const skill = mark.hear ? "ru2en" : "en2ru";
    const now = Date.now();
    const rows = reviewRows(stNow.current.seen, [{ word, direction, grade }], now, "drive", schedulerOpts(stNow.current));
    update((p) => {
      const r = applyGrade(p.seen, p.trouble, word, direction, grade, now, schedulerOpts(p), skill);
      return { ...p, seen: r.seen, trouble: r.trouble };
    }, rows);
  };
  const streaks = useRef(null);
  const lastTask = useRef(null);
  const noteFirstTry = (mark, right) => {
    if (!mark || mark.t !== "mark" || !mark.item || mark.focus || mark.build || mark.preview) return false;
    const key = mark.item.kind === "word" ? mark.item.b || mark.item.ru : mark.item.ru;
    if (!key) return false;
    // Counted here as well as saved: the loop that calls this was started
    // with the state as it was, and would read every answer's streak as 1.
    if (!streaks.current) streaks.current = { ...(st.driveKnown || {}) };
    const streak = right ? (streaks.current[key] || 0) + 1 : 0;
    streaks.current[key] = streak;
    update((p) => {
      const kept = { ...(p.driveKnown || {}) };
      if (streak) kept[key] = streak; else delete kept[key];
      return { ...p, driveKnown: kept };
    });
    if (right && streak >= DRIVE_KNOWN_STREAK && prefs.mastered) {
      removed.current.add(key);
      return true;
    }
    return false;
  };

  /* Whether a mark has been taken out of this drive: its own word or sentence,
     or the sentence it was working towards. */
  const isRemoved = (s) => removed.current.size > 0 && !s.focus
    && (removed.current.has(s.item.b || s.item.ru) || (!!s.of && removed.current.has(s.of)));

  const play = async (from) => {
    const mine = ++run.current;
    const gone = () => run.current !== mine;
    lastTask.current = null;              // a fresh start says what is asked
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
        show(k);
        // What is asked, said when it changes (core/drive.js taskOf).
        const task = taskOf(s);
        if (task && task !== lastTask.current) {
          lastTask.current = task;
          await speakLine(TASK_CUES[task], { lang: "en", rate: rateOf(speed.current) });
          if (gone()) return;
        }
      } else if (s.t === "gap") {
        if (s.answer && canCheck()) await answerGap(sc, k, gone);
        else await gapWithEar(s.ms, gone);
      }
      else if (s.t === "en") { await speakLine(s.text, { lang: "en", rate: rateOf(speed.current) }); }
      else if (s.t === "ru") {
        await say(s.text, { repeat: false, rate: rateOf(speed.current) }); await whenIdle();
      }
      k++;
    }
  };

  // The next episode, once its script is built.
  useEffect(() => {
    if (chain.current && script.length) {
      chain.current = false;
      const line = announce.current;
      announce.current = null;
      if (!line) play(0);
      else {
        // A press during the announcement (pause, leaving) supersedes it.
        const mine = run.current;
        speakLine(line, { lang: "en", rate: rateOf(speed.current) })
          .then(() => { if (alive.current && run.current === mine) play(0); });
      }
    }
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
  /* The direction is the learner's to pick, once, before the first drive
     (2026-12-02); it is remembered, and changed in Drive's options. */
  const [choosing, setChoosing] = useState(false);
  const startAfterPick = useRef(false);
  const begin = () => {
    if (stateRef.current !== "paused" && !directionChosen(st.drivePrefs)) { setChoosing(true); return; }
    start();
  };
  const pick = (direction) => {
    setChoosing(false);
    startAfterPick.current = true;
    update((p) => ({ ...p, drivePrefs: { ...drivePrefs(p.drivePrefs), direction } }));
  };
  // The script is rebuilt for the direction picked; play starts once it has been.
  useEffect(() => {
    if (startAfterPick.current && directionChosen(st.drivePrefs)) { startAfterPick.current = false; start(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.drivePrefs]);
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
      case "nextLesson": nextLesson(); break;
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
    onLive: (text) => {
      // A sentence being answered: each word coloured as it arrives.
      if (pendingAnswer.current && saidFor.current) setSaid({ target: saidFor.current, text, final: false });
      return onText(text);
    },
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
    /* Android ends a quiet stretch with an error ("no speech"), and the hook
       then reports the silence as well. Only a real refusal puts the paused
       ear down: dropping it on every error meant that one quiet moment while
       paused and the drive heard no more commands (the owner, 2026-12-03:
       "Accept verbal commands when the user pauses"). */
    onError: (err) => { if (!TRANSIENT[err]) pausedListen.current = false; settle(null); },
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

  /* Over the lock screen while a drive is under way and this screen is the
     one in front (remote.js useOverLock). Locked, the header goes: nothing
     but the drive is reachable without unlocking, and Back leaves it, which
     puts the lock in front again. */
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    if (!navigation || !navigation.addListener) return undefined;
    const a = navigation.addListener("focus", () => setFocused(true));
    const b = navigation.addListener("blur", () => setFocused(false));
    return () => { a(); b(); };
  }, [navigation]);
  const locked = useOverLock(focused && (state === "playing" || state === "paused"));
  useEffect(() => {
    if (navigation && navigation.setOptions) navigation.setOptions({ headerShown: !locked });
  }, [locked, navigation]);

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
    : list.lesson ? `${list.title} · Lesson ${list.part}`
    : list.scene || list.review ? `${list.title} · ${trackTitle(list)}`
    : list.sentences && !list.film && list.parts > 1 ? `${list.title} · ${list.part}` : list.title;
  const lessonWordCount = list.lesson ? list.groups.reduce((n, g) => n + g.items.length, 0) : 0;
  const empty = !script.length;
  const micState = !prefs.voice || voiceDown.current || rec.block ? "off" : rec.phase === "listening" ? "listening" : "on";
  const sleepLeft = sleep ? Math.max(1, Math.ceil((sleep - Date.now()) / 60000)) : null;
  const blockNote = rec.block ? {
    text: rec.block.why === "model" && !inter ? "Voice needs English installed for offline recognition" : rec.block.text,
    action: rec.block.why === "model" && rec.block.canGet ? { label: "Get English", run: rec.getModel } : null,
  } : null;

  return (
    // Locked there is no header, so the screen takes the status bar's inset itself.
    <Screen scroll={false} safeTop={locked}>
      <View style={{ flex: 1, padding: 20, justifyContent: "space-between" }}>
        {night ? (
          /* Night (the canvas's "Drive · simpler", 2026-12-03): one quiet line
             saying what is playing, and how far through it as a bar. */
          <View style={{ gap: 10 }}>
            {locked ? <Muted testID="drive-locked" style={{ fontSize: 12 }}>Unlock to leave Drive</Muted> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text testID="drive-title" numberOfLines={1}
                    style={{ color: locked ? t.ink : t.ink3, fontSize: locked ? 15 : 14, fontWeight: locked ? "600" : "500", flex: 1 }}>
                {heading}
              </Text>
              {sleepLeft ? <Muted testID="drive-sleep-left" style={{ fontSize: 12 }}>{`Sleep ${sleepLeft}m`}</Muted> : null}
              <Mic state={micState} onPress={toggleVoice} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View testID="drive-progress" accessible
                    accessibilityLabel={now ? `${now.at + 1} of ${now.of}` : "Not started"}
                    style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: t.surface3, overflow: "hidden" }}>
                <View style={{ width: `${now && now.of ? Math.round((now.at + 1) / now.of * 100) : 0}%`, height: 4,
                               borderRadius: 2, backgroundColor: t.brand }} />
              </View>
              <Muted testID="drive-length" style={{ fontSize: 12 }}>
                {now ? `${now.at + 1}/${now.of}` : `${minutes} min`}
              </Muted>
            </View>
            {blockNote ? <MicNote testID="drive-voice-note" note={blockNote} /> : null}
          </View>
        ) : (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text testID="drive-title" style={{ color: t.ink, fontSize: T.head, fontWeight: "700", flex: 1 }}>{heading}</Text>
            <Mic state={micState} onPress={toggleVoice} />
          </View>
          <Muted testID="drive-length">
            {now ? `${now.at + 1} of ${now.of}`
              : list.lesson ? [`${lessonWordCount} ${lessonWordCount === 1 ? "word" : "words"}`,
                  list.targets.length ? `${list.targets.length} ${list.targets.length === 1 ? "sentence" : "sentences"}` : "",
                  `about ${minutes} min`].filter(Boolean).join(" · ")
              : list.sentences ? `${list.targets.length} ${list.targets.length === 1 ? "sentence" : "sentences"} · about ${minutes} min`
              : `${groups.length} ${groups.length === 1 ? "group" : "groups"} · about ${minutes} min`}
          </Muted>
          {blockNote ? <MicNote testID="drive-voice-note" note={blockNote} /> : null}
        </View>
        )}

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
              {/* The task, as the voice says it (core/drive.js taskOf). */}
              {now.task ? <Text testID="drive-task" style={{ color: t.ink3, fontSize: T.small, fontWeight: "700", letterSpacing: 0.6 }}>{now.task.toUpperCase()}</Text> : null}
              <View testID="drive-en-wrap">
                <Text testID="drive-en" style={{ color: t.ink2, fontSize: T.title, textAlign: "center" }}>
                  {now.item.en}
                </Text>
              </View>
              <View testID="drive-ru-wrap">
                {/* Every word a link (the sheet, then More); touching one pauses the drive. */}
                <View onStartShouldSetResponderCapture={() => { if (stateRef.current === "playing") pause(false); return false; }}>
                  {said && fold(said.target) === fold(now.item.ru) ? (
                    <SaidWords target={said.target} marks={liveMarks(said.text, said.target, IX, said.final, true)} size={T.title} />
                  ) : (
                    <Linked testID="drive-ru" text={now.item.ru} size={now.item.kind === "word" ? T.hero : T.title}
                            selectable={false} style={{ fontWeight: "700", textAlign: "center" }} />
                  )}
                </View>
              </View>
            </>
          ) : list.sentences ? (
            <View testID="drive-targets" style={{ alignItems: "center", gap: 10 }}>
              <Muted style={{ textAlign: "center" }} numberOfLines={2}>{plainTitle(list.video)}</Muted>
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
        ) : night ? (
          /* Night: three tall keys for the thumb at the wheel (taller still
             over the lock screen) and one quiet line of words under them —
             Again, Next lesson, More (the owner, 2026-12-03: "a little less
             busy and more functional"). While Feedback waits for an answer the
             Next key is the answer key: the same place the headset's forward
             already reveals it, so nothing moves under a thumb and no fourth
             key stands over the three. */
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "stretch" }}>
              <Key testID="drive-back" hint="Previous" tall={locked ? 112 : 88} onPress={() => jump(-1)}>
                <Glyph d="M6 5h2v14H6zM20 5v14L9 12z" color={t.ink} />
              </Key>
              <Key testID="drive-play" hint={playing ? "Pause" : "Play"} size="big" tall={locked ? 112 : 88} on={playing} primary
                   onPress={playing ? () => pause(false) : begin} style={{ flex: 1.4 }}>
                <Glyph d={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"} size={40} color={t.brandOn} />
              </Key>
              {inter && waiting ? (
                <Key testID="drive-reveal" hint="Reveal the answer" label="Answer" tall={locked ? 112 : 88} on
                     onPress={() => settle({ giveUp: true })}>
                  <Glyph d="M12 5C6.5 5 2.7 9.2 2 12c.7 2.8 4.5 7 10 7s9.3-4.2 10-7c-.7-2.8-4.5-7-10-7zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"
                         size={26} color={t.brandInk} />
                </Key>
              ) : (
                <Key testID="drive-next" hint="Next" tall={locked ? 112 : 88} onPress={() => jump(1)}>
                  <Glyph d="M16 5h2v14h-2zM4 5v14l11-7z" color={t.ink} />
                </Key>
              )}
            </View>
            {focus ? (
              <>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Key testID="drive-continue" label="Continue" tall={56} on onPress={tap(carryOn)} />
                </View>
                <View testID="drive-focus-choices" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {focus.choices.map((c) => (
                    <Key key={c.id} testID={`drive-focus-${c.id}`} label={c.name} tall={52} on={focus.only === c.id}
                         onPress={tap(() => enterFocus("focus", c.id))} style={{ flexBasis: "30%", flexGrow: 1 }} />
                  ))}
                </View>
              </>
            ) : null}
            <View style={{ flexDirection: "row" }}>
              <QuietKey testID="drive-once" label="Again" onPress={tap(onceAgain)} />
              <QuietKey testID="drive-next-lesson" label="Next lesson" onPress={tap(nextLesson)} />
              {locked ? null : (
                <QuietKey testID="drive-menu" label="More" on={inter || looping || !!sleep} onPress={() => setMenu(true)} />
              )}
            </View>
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
              <Key testID="drive-play" hint={playing ? "Pause" : "Play"} size="big" on={playing}
                   onPress={playing ? () => pause(false) : begin} style={{ flex: 1.6 }}>
                <Glyph d={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"} size={44}
                       color={playing ? t.brandInk : t.ink} />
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
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Key testID="drive-feedback" label="Feedback" on={inter} onPress={tap(() => setFeedback(!inter))} />
              <Key testID="drive-commands" label="Commands" onPress={() => setCommandsOpen(true)} />
              <Key testID="drive-more" label="More" onPress={openCard} />
            </View>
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
            ) : (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Key testID="drive-conjugate" label="Conjugate" onPress={tap(() => enterFocus("conjugate"))} />
                <Key testID="drive-forms" label="Forms" onPress={tap(() => enterFocus("forms"))} />
                <Key testID="drive-next-lesson" label="Next lesson" onPress={tap(nextLesson)} />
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
              <Key testID="drive-repeat" label="Repeat" on={looping} onPress={tap(() => setLoop(!looping))} />
              <Key testID="drive-sleep" label={sleepLeft ? `Sleep ${sleepLeft}m` : "Sleep"} on={!!sleep}
                   onPress={() => { setMenu(false); setSleepPick(true); }} />
            </View>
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
      {choosing ? (
        <Bubble testID="drive-direction-pick" title="How do you want to drive?" onClose={() => setChoosing(false)}>
          <View style={{ gap: 8 }}>
            {DRIVE_OPTIONS.direction.map((d) => (
              <Key key={d.id} testID={`drive-direction-${d.id}`} label={d.name} onPress={() => pick(d.id)} />
            ))}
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
