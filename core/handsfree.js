/* Hands-free flashcards: what a spoken answer means (the owner, 2026-12-08:
 * "a flashcard specific drive mode. This will wait after each card is
 * presented for the user to give the verbal self assessment").
 *
 * The card is read, turned and read again by the Study screen
 * (native/src/handsfree.js); this file only says what was said. A grade is one
 * of the four buttons; a command acts on the sitting. English first, since the
 * microphone listens in English, with the Russian and the Cyrillic spellings an
 * engine switching languages writes for the same words.
 *
 * The **last** thing said wins: "good… no, easy" is Easy. Commands are matched
 * before grades, so "say it again" repeats the card rather than grading it
 * Again. No DOM, no platform: core.test.mjs holds it. */

import { fold } from "./util.js";

export const GRADE_WORDS = {
  1: ["again", "forgot", "forgotten", "fail", "failed", "wrong", "no idea", "don't know", "dont know",
      "снова", "заново", "опять", "не знаю", "эгейн"],
  2: ["hard", "difficult", "tough", "трудно", "сложно", "тяжело", "хард"],
  3: ["good", "okay", "ok", "got it", "correct", "хорошо", "нормально", "гуд"],
  4: ["easy", "too easy", "легко", "изи"],
};

export const HANDS_COMMANDS = {
  repeat: ["repeat", "say it again", "say again", "one more time", "повтори", "ещё раз", "еще раз"],
  undo: ["undo", "go back", "back", "назад", "отмена"],
  skip: ["skip", "next", "pass", "пропусти", "дальше", "скип"],
  stop: ["stop", "pause", "finish", "стоп", "хватит", "пауза"],
};

/* Every word the engine should be told to expect (`bias`). */
export const HANDS_WORDS = [...new Set([
  ...Object.values(GRADE_WORDS).flat(), ...Object.values(HANDS_COMMANDS).flat(),
])];

const norm = (s) => ` ${fold(String(s || "")).replace(/[^a-zа-я0-9' ]+/g, " ").replace(/\s+/g, " ").trim()} `;

/* Where the last whole-word occurrence of a phrase ends, or -1. */
function lastEnd(text, phrase) {
  const p = ` ${norm(phrase).trim()} `;
  const at = text.lastIndexOf(p);
  return at < 0 ? -1 : at + p.length;
}

/* → { grade: 1–4 } | { command: "repeat"|"undo"|"skip"|"stop" } | null.
   A command found anywhere is taken over a grade said before it; a grade said
   after a command ("back… no, good") is the grade. Of two grades, the later. */
export function parseHandsFree(text) {
  const t = norm(text);
  if (!t.trim()) return null;
  let best = null, grade = null;
  const take = (end, out, rank) => {
    if (end < 0) return;
    if (!best || end > best.end || (end === best.end && rank > best.rank)) best = { end, out, rank };
  };
  for (const [g, words] of Object.entries(GRADE_WORDS)) {
    for (const w of words) {
      const end = lastEnd(t, w);
      take(end, { grade: Number(g) }, 0);
      if (end >= 0 && (!grade || end > grade.end)) grade = { end, out: { grade: Number(g) } };
    }
  }
  // A command outranks a grade ending at the same place: "say it again".
  for (const [c, words] of Object.entries(HANDS_COMMANDS)) {
    for (const w of words) take(lastEnd(t, w), { command: c }, 1);
  }
  // "Good, next": the grade already moves on, so a skip beside it is not one.
  if (best && best.out.command === "skip" && grade) return grade.out;
  return best ? best.out : null;
}

/* How long the card waits, front up, before it turns: room to answer in one's
   head. A sentence takes longer to recall than a word. */
export const THINK_MS = { word: 3000, sentence: 5000 };
/* Silences in a row before the microphone is put down and the card simply
   waits for a tap ("Listen" picks it up again). */
export const QUIET_TRIES = 4;
