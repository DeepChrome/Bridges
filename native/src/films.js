/* A film watched in parts, as a course of its own.
 *
 * The owner, 2026-11-28: *"let's create a module that uses the video series
 * Brat that's online and accessible in YouTube in 8 parts to be an immersive
 * exercise. The exercise will have the user watch those parts, answer
 * questions, pause at parts if needed that illustrate a point."*
 *
 * The parts are ordinary library videos — the same summary, player and five
 * questions as any other (§30bv) — so nothing about watching one is new. What
 * a film adds is authored (data/curated/films.json, shipped as `films`): the
 * order, a line to listen for before each part, and its **moments**: lines
 * worth stopping on, each with its English and the one thing it shows. The
 * player pauses on them; the summary lists them.
 *
 * Pure but for the payload: no React here. */
import DATA from "../assets/data.json";
import { videos } from "./data";
import { fold } from "@core/util";

export const FILMS = DATA.films || {};

let byVideo = null;
/* The film and part a video is, or null: `{ film, id, part }`. */
export function filmOf(videoId) {
  if (!byVideo) {
    byVideo = {};
    for (const id in FILMS) for (const part of FILMS[id].parts || []) byVideo[part.id] = { film: FILMS[id], id, part };
  }
  return byVideo[videoId] || null;
}
export const isFilmPart = (v) => !!(v && filmOf(v.id));

/* A film's parts with the library's own record of each (length, questions). */
export function partsOf(film) {
  const lib = new Map(videos().map((v) => [v.id, v]));
  return (film.parts || []).map((p) => ({ ...p, video: lib.get(p.id) || null })).filter((p) => p.video);
}

/* How long a line takes to say, near enough to pause just after it: the
   run-up the moment's `t` was set before the line, and a third of a second a
   word. Capped, so a mis-set moment cannot hold the pause off for a minute. */
export const MOMENT_LEAD_MS = 1500;
export function momentEnd(m) {
  const words = String(m.ru || "").trim().split(/\s+/).filter(Boolean).length;
  return m.t + MOMENT_LEAD_MS + Math.min(9000, 900 + 380 * words);
}
/* The moment the position has just passed, if it has not been shown: within
   `window` ms after its end, so a seek far past it does not fire it. */
export function momentDue(moments, ms, shown, window = 1600) {
  for (let k = 0; k < (moments || []).length; k++) {
    if (shown && shown.has(k)) continue;
    const end = momentEnd(moments[k]);
    if (ms >= end && ms < end + window) return k;
  }
  return -1;
}

/* ------------------------------------------------- a moment's interaction
 *
 * The owner, 2026-11-28: *"rather than ONLY a grammar point it would be nice
 * to see a combination of questions, multiple choice and other forms… some
 * that just point out some structure… should be followed by some sort of
 * comprehension check… you can also pre-empt the user before an example comes
 * up… that way the interaction can happen on either side of the action."*
 *
 * So a moment carries a `check` — a question about what the line meant
 * (`choice`), the line with a word out and four to choose from (`gap`), or
 * the same with the word to write (`type`) — and, some of them, a `pre`: what
 * to listen for, shown in a pause just *before* the line. The point is what
 * the check's answer is followed by, never the whole of the stop. Nothing
 * here is graded into the scheduler: it is a film, watched. */

export const MARK_LABELS = { choice: "Question", gap: "Fill the gap", type: "Write the word" };
export const markLabel = (m) => (m && m.check && MARK_LABELS[m.check.kind]) || "Key line";

/* The moment whose line is about to be said and which has something to say
   first: from just before its `t` (set a breath ahead of the line) for
   `window` ms, so playing into it fires it and a seek past it does not. */
export function preDue(moments, ms, shown, window = 1200) {
  for (let k = 0; k < (moments || []).length; k++) {
    const m = moments[k];
    if (!m.pre || (shown && shown.has(k))) continue;
    if (ms >= m.t - 200 && ms < m.t + window) return k;
  }
  return -1;
}

/* The line with the checked word blanked: the first whole-word match. */
export function gapped(m) {
  const word = m && m.check && m.check.word;
  if (!word) return m ? m.ru : "";
  let done = false;
  return m.ru.replace(/[А-Яа-яЁё-]+/g, (w) => {
    if (done || fold(w) !== fold(word)) return w;
    done = true;
    return "___";
  });
}

/* A check's options in a shuffled order, the right one flagged (the file
   lists it first). */
export function optionsOf(check, rng = Math.random) {
  const list = ((check && check.options) || []).map((label, k) => ({ label, right: k === 0 }));
  for (let k = list.length - 1; k > 0; k--) {
    const j = Math.floor(rng() * (k + 1));
    [list[k], list[j]] = [list[j], list[k]];
  }
  return list;
}
export const rightWord = (check, typed) => !!check && fold(typed || "") === fold(check.word || "") && !!fold(typed || "");