/* Drive mode's spoken commands and big keys (2026-11-10). Pinned here: the
   ear opens in a pause and listens for English with the commands as its hint,
   never while something plays; "pause" heard mid-pause pauses and the ear
   stays open so "continue" resumes; "repeat" keeps the item coming round and
   "continue" lets it go on; "conjugate" plays the verb's tables with a key per
   tense and Continue returns to the lesson; "forms" on a noun offers its
   cases; a recogniser with no English model ends voice for the sitting and
   says so; the sleep timer ends the drive; nothing is graded. */

/* The drive's English is bought clips now (enclips.test.js holds that); this
   file checks what is said and in what order, which it reads off the phone's
   voice, so the English here is the phone's. */
jest.mock("../src/wordaudio", () => ({ ...jest.requireActual("../src/wordaudio"), EN_CLIPS: {}, enClip: () => null }));

import React from "react";
import { render, screen, fireEvent, act, waitFor, within } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { DriveEpisode, episodes } from "../src/screens/Drive";
import { L } from "../src/data";
import { COMMAND_WORDS, COMMANDS } from "@core/drive";

const base = { v: 9, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {},
  speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"] };

async function seed(state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  // A direction picked, as a learner has before their first drive (the sheet is tested on its own).
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, ...state, drivePrefs: { direction: "say", ...(state.drivePrefs || {}) } }));
}
async function openEpisode(id, state) {
  await seed(state);
  return await render(<SessionProvider><DriveEpisode route={{ params: { id } }} /></SessionProvider>);
}
const playing = () => screen.getByTestId("drive-play").props.accessibilityLabel === "Pause";
const ear = () => global.__stt.calls.length;
/* Said into the next pause: waits for the ear to open afresh, then speaks
   into it as a partial — the engine's start and its hearing are one moment
   in the mock, so a fresh start is an open ear. */
const hear = async (transcript, isFinal = false) => {
  const n = ear();
  await waitFor(() => expect(ear()).toBeGreaterThan(n), { timeout: 8000 });
  await act(async () => { global.__stt.emit("result", { results: [{ transcript, confidence: 0.9 }], isFinal }); });
};
/* The Russian is word links now, so its text is read through its children. */
const textOf = (n) => (typeof n === "string" ? n : (n.children || []).map(textOf).join(""));
const on = (id) => !!screen.getByTestId(id).props.accessibilityState.selected;
/* An episode whose first word is a verb, and one whose first word is a noun. */
const firstWord = (e) => L[e.groups[0].items[0].i];
const episodeWith = (p) => episodes().find((e) => firstWord(e).p === p && (firstWord(e).t || []).length);

/* The pauses are real seconds (waitMs is a clock, and the mock's clips end
   when they end), so a test that lives through three of them needs the room. */
jest.setTimeout(40000);

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear(); global.__stt.reset();
  global.__spoke = []; global.__players = []; global.__played = [];
});
afterEach(async () => { await flushState(); });

it("listens for English in the pause, with the commands as its hint, and pauses on 'pause'", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  // The ear opens for the pause after the English: an English, self-ending
  // attempt; a command on a partial, with no need to wait the silence out.
  await hear("pause");
  const opts = global.__stt.calls[0];
  expect(opts.lang).toBe("en-US");
  expect(opts.continuous).toBe(true);
  expect(opts.contextualStrings).toEqual(expect.arrayContaining(COMMAND_WORDS.slice(0, 3)));
  expect(playing()).toBe(false);
  expect(screen.getByTestId("drive-heard").props.children).toBe("Pause");
  expect(global.__sounding()).toEqual([]);
  // Paused, the ear reopens so "continue" can be heard.
  await hear("continue");
  await waitFor(() => expect(playing()).toBe(true));
  // Nothing was graded.
  const saved = await global.__db.saved("p1");
  expect(Object.keys((saved && saved.seen) || {})).toEqual([]);
});

it("'repeat' keeps the item coming round until 'continue'", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await hear("repeat");
  const item = textOf(screen.getByTestId("drive-ru"));
  expect(on("drive-repeat")).toBe(true);
  // Three pauses later it is still the same item.
  for (let k = 0; k < 3; k++) { const n = ear(); await waitFor(() => expect(ear()).toBeGreaterThan(n), { timeout: 8000 }); }
  expect(textOf(screen.getByTestId("drive-ru"))).toBe(item);
  await hear("continue");
  expect(on("drive-repeat")).toBe(false);
  // The key does the same as the word.
  await act(async () => { fireEvent.press(screen.getByTestId("drive-repeat")); });
  expect(on("drive-repeat")).toBe(true);
});

it("'conjugate' plays the verb's tables with a key per tense; Continue returns to the lesson", async () => {
  const e = episodeWith("verb");
  expect(e).toBeTruthy();
  await openEpisode(e.id, { drivePrefs: { names: false, sentences: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  const verb = firstWord(e);
  await hear("conjugate");
  await waitFor(() => expect(screen.getByTestId("drive-focus-choices")).toBeTruthy());
  const tenses = within(screen.getByTestId("drive-focus-choices"));
  expect(tenses.queryByTestId("drive-focus-past") || tenses.queryByTestId("drive-focus-present")
         || tenses.queryByTestId("drive-focus-future")).toBeTruthy();
  expect(screen.queryByTestId("drive-conjugate")).toBeNull();
  // The word stays on screen as the group, a cell of its table as the item.
  await waitFor(() => expect(screen.getByTestId("drive-group").props.children).toBe(verb.w || verb.b), { timeout: 5000 });
  // A tense key narrows to that table.
  const past = tenses.queryByTestId("drive-focus-past");
  if (past) {
    await act(async () => { fireEvent.press(past); });
    expect(on("drive-focus-past")).toBe(true);
  }
  await act(async () => { fireEvent.press(screen.getByTestId("drive-continue")); });
  expect(screen.queryByTestId("drive-focus-choices")).toBeNull();
  expect(screen.getByTestId("drive-conjugate")).toBeTruthy();
  await waitFor(() => expect(textOf(screen.getByTestId("drive-ru"))).toBe(verb.w || verb.b), { timeout: 5000 });
});

it("'forms' on a noun offers its cases; 'conjugate' on it is said to be no verb", async () => {
  const e = episodeWith("noun");
  expect(e).toBeTruthy();
  await openEpisode(e.id, { drivePrefs: { names: false, sentences: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await hear("conjugate");
  await waitFor(() => expect(screen.getByTestId("drive-heard").props.children).toBe("Not a verb"));
  expect(global.__spoke).toContain("Not a verb");
  expect(screen.queryByTestId("drive-focus-choices")).toBeNull();
  await hear("genitive");
  await waitFor(() => expect(screen.getByTestId("drive-focus-choices")).toBeTruthy());
  expect(on("drive-focus-genitive")).toBe(true);
  expect(within(screen.getByTestId("drive-focus-choices")).queryByTestId("drive-focus-past")).toBeNull();
});

it("with no English model, voice ends for the sitting and the note offers it", async () => {
  global.__stt.locales = { locales: ["ru-RU", "en-US"], installedLocales: ["ru-RU"] };
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await waitFor(() => expect(ear()).toBeGreaterThan(0), { timeout: 5000 });
  await act(async () => { global.__stt.emit("error", { error: "language-not-supported", message: "not downloaded" }); });
  expect((await screen.findByTestId("drive-voice-note")).props.children).toBeTruthy();
  expect(screen.getByTestId("drive-voice-note-action").props.children).toBe("Get English");
  expect(screen.getByTestId("drive-voice").props.accessibilityLabel).toBe("Voice commands off");
  const n = ear();
  await act(async () => { await new Promise((r) => setTimeout(r, 3500)); });
  expect(ear()).toBe(n);
  expect(playing()).toBe(true);
});

it("the microphone key turns voice off and no pause listens", async () => {
  await openEpisode(1, { drivePrefs: { voice: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 3000)); });
  expect(ear()).toBe(0);
  expect(screen.getByTestId("drive-voice").props.accessibilityLabel).toBe("Voice commands off");
});

it("the sleep timer ends the drive, and says so", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-sleep")); });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-sleep-10")); });
  expect(on("drive-sleep")).toBe(true);
  const realNow = Date.now;
  const start = realNow();
  Date.now = () => start + 11 * 60000;
  try {
    await act(async () => { fireEvent.press(screen.getByTestId("drive-play")); });
    await screen.findByTestId("drive-slept", {}, { timeout: 5000 });
    expect(screen.getByTestId("drive-done")).toBeTruthy();
    expect(global.__sounding()).toEqual([]);
    expect(global.__players[0].freed).toBe(true);
  } finally { Date.now = realNow; }
});

/* Feedback (2026-11-30): the pause waits for the answer and checks it. */
const heardLine = () => screen.getByTestId("drive-heard").props.children;

it("with Feedback on, a wrong answer brings the challenge again, a right one the cue and a grade", async () => {
  await openEpisode(1, { drivePrefs: { interactive: true, names: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  expect(on("drive-feedback")).toBe(true);
  const item = episodes()[0].groups[0].items[0];
  const asked = () => global.__spoke.filter((x) => x === item.en).length;
  // It listens in Russian, following English so a command is still heard.
  // (The ear is already open for the first answer by the time the English shows.)
  await waitFor(() => expect(ear()).toBeGreaterThan(0), { timeout: 8000 });
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: "совсем другое", confidence: 0.9 }], isFinal: true }); });
  expect(global.__stt.calls[global.__stt.calls.length - 1].lang).toBe("ru-RU");
  await waitFor(() => expect(heardLine()).toBe("Try again"), { timeout: 6000 });
  await waitFor(() => expect(asked()).toBe(2), { timeout: 6000 });
  const before = global.__played.length;
  // The second attempt's ear, opened after the challenge was said again.
  await waitFor(() => expect(ear()).toBeGreaterThanOrEqual(2), { timeout: 8000 });
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: item.ru, confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(heardLine()).toBe("Correct"), { timeout: 6000 });
  // The cue, then the answer said as ever.
  await waitFor(() => expect(global.__played.length).toBeGreaterThan(before + 1), { timeout: 6000 });
  expect(asked()).toBe(2);
  /* Right on the second try: graded Hard, on the card and on English → Russian
     (2026-12-04: a drive's right answers raise the word's score). */
  await flushState();
  const saved = await global.__db.saved("p1");
  const entry = saved.seen[item.b];
  expect(entry && entry.recognise).toBeTruthy();
  expect(entry.en2ru).toBeTruthy();
  expect(entry.ru2en).toBeUndefined();
});

/* The way past an answer you do not know (2026-11-30): one large key. */
it("Reveal answer ends the wait at once: the answer is said, nothing is asked again", async () => {
  await openEpisode(1, { drivePrefs: { interactive: true, names: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  const item = episodes()[0].groups[0].items[0];
  const asked = () => global.__spoke.filter((x) => x === item.en).length;
  await waitFor(() => expect(ear()).toBeGreaterThan(0), { timeout: 8000 });
  await waitFor(() => expect(on("drive-reveal")).toBe(true), { timeout: 4000 });
  const before = global.__played.length;
  await act(async () => { fireEvent.press(screen.getByTestId("drive-reveal")); });
  await waitFor(() => expect(global.__played.length).toBeGreaterThan(before), { timeout: 6000 });
  expect(asked()).toBe(1);
  expect(heardLine()).not.toBe("Try again");
});

it("the Reveal key is there only with Feedback on", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  expect(screen.queryByTestId("drive-reveal")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-feedback")); });
  expect(screen.getByTestId("drive-reveal")).toBeTruthy();
});

it("'feedback' turns it on by voice; 'remove' sets the word aside and moves on; Commands lists them", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  expect(on("drive-feedback")).toBe(false);
  await hear("feedback");
  expect(on("drive-feedback")).toBe(true);
  expect(heardLine()).toBe("Feedback on");
  await act(async () => { fireEvent.press(screen.getByTestId("drive-feedback")); });
  expect(on("drive-feedback")).toBe(false);
  const first = textOf(screen.getByTestId("drive-ru"));
  const word = episodes()[0].groups[0].items[0].b;
  await hear("remove");
  expect(heardLine()).toBe("Removed");
  await waitFor(() => expect(textOf(screen.getByTestId("drive-ru"))).not.toBe(first), { timeout: 8000 });
  await flushState();
  const saved = await global.__db.saved("p1");
  expect(Object.keys(saved.lowPriority || {})).toEqual([word]);
  await act(async () => { fireEvent.press(screen.getByTestId("drive-commands")); });
  const sheet = within(screen.getByTestId("drive-commands-sheet"));
  for (const c of COMMANDS) expect(sheet.getByText(c.does)).toBeTruthy();
});

/* The owner, 2026-12-03, four things. */

/* 1. "Add a ding noise in drive mode when feedback is correct": there was one,
   at the quiet volume a lesson uses and cut off as the microphone let go. */
it("a right answer rings the cue at full volume, and its first-try streak is kept", async () => {
  await openEpisode(1, { drivePrefs: { interactive: true, names: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  const item = episodes()[0].groups[0].items[0];
  await waitFor(() => expect(ear()).toBeGreaterThan(0), { timeout: 8000 });
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: item.ru, confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(heardLine()).toBe("Correct"), { timeout: 6000 });
  await waitFor(() => expect(global.__players.some((p) => p.volume === 1 && p.sounding !== undefined)).toBe(true), { timeout: 4000 });
  await flushState();
  const saved = await global.__db.saved("p1");
  expect(saved.driveKnown[item.b]).toBe(1);
});

/* 2. "Adjust to different words if the user is consistently getting a word
   correct": the third first-try right in a row, and the word makes way. */
it("the third first-try right in a row skips the word for the rest of the drive", async () => {
  const item = episodes()[0].groups[0].items[0];
  await openEpisode(1, { driveKnown: { [item.b]: 2 }, drivePrefs: { interactive: true, names: false } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await waitFor(() => expect(ear()).toBeGreaterThan(0), { timeout: 8000 });
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: item.ru, confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(heardLine()).toBe("Known · moving on"), { timeout: 6000 });
  // The word is not asked again in this drive.
  const asked = () => global.__spoke.filter((x) => x === item.en).length;
  await act(async () => { await new Promise((r) => setTimeout(r, 12000)); });
  expect(asked()).toBe(1);
  await flushState();
  expect((await global.__db.saved("p1")).driveKnown[item.b]).toBe(3);
});

/* 3. "Accept verbal commands when the user pauses": Android ends a quiet
   stretch with a "no speech" error, which used to put the ear down for good. */
it("paused, a quiet stretch does not stop it listening for commands", async () => {
  await openEpisode(1);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await hear("pause");
  expect(playing()).toBe(false);
  // Paused, the ear reopens; then nothing is said and Android reports it.
  const n = ear();
  await waitFor(() => expect(ear()).toBeGreaterThan(n), { timeout: 8000 });
  await act(async () => { global.__stt.emit("error", { error: "no-speech", message: "" }); });
  await hear("continue");
  await waitFor(() => expect(playing()).toBe(true));
});

/* The owner, 2026-12-03: "highlight what was said well and what wasn't (like
   Duolingo) when it's a sentence… live… but make sure it's accurate". */
it("a spoken sentence is coloured word by word as it is heard, and finally as judged", async () => {
  const { hubs } = require("../src/screens/Drive");
  const { recallScript } = require("@core/drive");
  const review = hubs()[0].tracks.find((e) => e.review);
  const first = recallScript(review.built, { direction: "say" }).find((s) => s.t === "gap" && s.answer).answer;
  const words = first.split(/\s+/);
  expect(words.length).toBeGreaterThan(1);
  await openEpisode(review.id, { drivePrefs: { interactive: true } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-said", {}, { timeout: 8000 });
  // Nothing heard yet: no word coloured.
  expect(screen.queryAllByTestId(/^drive-said-\d+-(ok|miss|near)$/).length).toBe(0);
  // The first word heard: green at once, the rest still waiting.
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: words[0], confidence: 0.9 }], isFinal: false }); });
  expect(screen.getByTestId("drive-said-0-ok")).toBeTruthy();
  expect(screen.getAllByTestId(/^drive-said-\d+-wait$/).length).toBe(words.length - 1);
  // Final, a wrong word for the second: that word red, the rest as said.
  const wrong = [words[0], "абракадабра", ...words.slice(2)].join(" ");
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: wrong, confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(screen.getByTestId("drive-said-1-miss")).toBeTruthy(), { timeout: 4000 });
  expect(screen.getByTestId("drive-said-0-ok")).toBeTruthy();
});

/* "When a lesson is complete make sure the voice announced lesson complete,
   next lesson and then the topic of that lesson." */
it("says the lesson is complete and names the next before playing it", async () => {
  const { hubs, lessonDone, trackTitle } = require("../src/screens/Drive");
  const hub = hubs()[0];
  const [a, b] = hub.tracks;
  const line = lessonDone(a, b);
  expect(line).toMatch(/^Lesson complete\. Next lesson: /);
  expect(line).toContain(trackTitle(b).replace(/\s·\s/g, ", "));
  expect(lessonDone(a, null)).toBe("Lesson complete.");
  // Into another episode, its name is said as well.
  const other = hubs()[1].tracks[0];
  expect(lessonDone(hub.tracks[hub.tracks.length - 1], other)).toContain(`${other.title}.`);
});

/* "next lesson" (the owner, 2026-12-03): on to the next drive at once, by
   voice or by its key. The one left is not marked done, and the voice names
   the next without calling the last one complete. */
it("'next lesson', said or pressed, moves on a whole drive and names it", async () => {
  const { hubs, nextLessonLine } = require("../src/screens/Drive");
  const [scene, next, third] = hubs()[0].tracks;
  await openEpisode(scene.id);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await hear("next lesson");
  const line = nextLessonLine(next);
  expect(line).toMatch(/^Next lesson: /);
  await waitFor(() => expect(global.__spoke).toContain(line), { timeout: 8000 });
  expect(global.__spoke.some((s) => /^Lesson complete/.test(s))).toBe(false);
  await waitFor(() => expect(screen.getByTestId("drive-title")).toHaveTextContent(new RegExp(`Lesson ${next.part}$`)), { timeout: 8000 });
  // The key does the same from the next one.
  await act(async () => { fireEvent.press(screen.getByTestId("drive-next-lesson")); });
  if (third) await waitFor(() => expect(global.__spoke).toContain(nextLessonLine(third)), { timeout: 8000 });
  // Skipped, so neither is marked done.
  await act(async () => { await flushState(); });
  const saved = global.__db.saved("p1");
  expect((saved.driveDone || {})[scene.id]).toBeUndefined();
  expect((saved.driveDone || {})[next.id]).toBeUndefined();
});

it("at the end of a track the voice says it is complete and names the next, then plays it", async () => {
  const { hubs, lessonDone } = require("../src/screens/Drive");
  const [scene, next] = hubs()[0].tracks;
  await openEpisode(scene.id);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  const line = lessonDone(scene, next);
  for (let k = 0; k < 40 && !global.__spoke.includes(line); k++) {
    await act(async () => { fireEvent.press(screen.getByTestId("drive-next")); });
  }
  await waitFor(() => expect(global.__spoke).toContain(line), { timeout: 8000 });
  // Then the next track plays, under its own title.
  await waitFor(() => expect(screen.getByTestId("drive-title")).toHaveTextContent(new RegExp(`Lesson ${next.part}$`)), { timeout: 8000 });
});