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
/* "Not good", "not easy", «не легко»: a grade word denied is no grade, and the
   card asks again rather than taking the opposite of what was meant. */
const DENIES = ["not", "no", "isn't", "isnt", "wasn't", "wasnt", "не"];
function denied(text, phrase, end) {
  const p = ` ${norm(phrase).trim()} `;
  const before = text.slice(0, end - p.length + 1).trimEnd();
  const last = before.slice(before.lastIndexOf(" ") + 1);
  return DENIES.includes(last);
}

/* `avoid`: text the card itself holds (its Russian and its English). A command
   found inside it is the learner saying the card — «назад» answered aloud must
   not undo the last card, nor "stop" switch the mode off (2026-12-09). */
export function parseHandsFree(text, avoid) {
  const t = norm(text);
  if (!t.trim()) return null;
  const own = avoid ? norm(avoid) : "";
  let best = null, grade = null;
  const take = (end, out, rank, phrase) => {
    if (end < 0) return;
    if (phrase && denied(t, phrase, end)) return;
    if (!best || end > best.end || (end === best.end && rank > best.rank)) best = { end, out, rank };
  };
  for (const [g, words] of Object.entries(GRADE_WORDS)) {
    for (const w of words) {
      const end = lastEnd(t, w);
      take(end, { grade: Number(g) }, 0, w);
      if (end >= 0 && !denied(t, w, end) && (!grade || end > grade.end)) grade = { end, out: { grade: Number(g) } };
    }
  }
  // A command outranks a grade ending at the same place: "say it again".
  // Only a command is kept out by the card's own words: a grade is asked for
  // after the card has been read, and "good" then means Good.
  for (const [c, words] of Object.entries(HANDS_COMMANDS)) {
    for (const w of words) {
      if (own && own.includes(` ${norm(w).trim()} `)) continue;
      take(lastEnd(t, w), { command: c }, 1);
    }
  }
  // "Good, next": the grade already moves on, so a skip beside it is not one.
  if (best && best.out.command === "skip" && grade) return grade.out;
  return best ? best.out : null;
}

/* Whether the engine heard a person at all: a transcript with a letter in it.
   Noise ends an attempt with no transcript, so anything that is written out
   was speech — the word, its translation, "next", "um". Front up, that is
   all it takes for the card to turn (the owner, 2026-12-09: "wait for any
   audio input… Whatever they say, then the answer comes"). */
export const isSpeech = (text) => /[a-zа-яё]/i.test(String(text || ""));

/* Whether a hearing is the phone's own reading come back through the
   microphone: every word of it is a word of what was just read aloud. A
   speaker, a car's Bluetooth above all, is still sounding after the player
   says it has finished, and the card turned on its own voice (the owner,
   2026-12-09: "drive is still immediately reading the answer rather than
   waiting for input"). Asked only in the first moments after the microphone
   opens; the learner saying the same word later is the learner. */
export function isEcho(said, read) {
  const a = norm(said).trim().split(" ").filter(Boolean);
  const b = new Set(norm(read).trim().split(" ").filter(Boolean));
  return a.length > 0 && b.size > 0 && a.every((w) => b.has(w));
}

/* The microphone stays open until this long passes with nothing said (the
   owner, 2026-12-09: "I don't want drive to toggle off listening unless no
   input is heard for 30 seconds"). The last HANDS_TICKS seconds tick, then the
   wrong-answer sound, then it waits for a tap ("Listen"). */
export const HANDS_TIMEOUT_MS = 30000;
export const HANDS_TICKS = 5;

/* Again and Hard take the wrong-answer sound, Good and Easy the right one. */
export const gradeCue = (g) => (g >= 3 ? "right" : "wrong");
