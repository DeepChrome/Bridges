/* Drive mode (core/drive.js, 2026-10-15): hands-free lessons as a playlist.
   Pinned here: episodes that follow the course chapter by chapter, and the
   learner's own playlists; an episode plays its groups English first; a
   silent carrier holds the lock screen and is let go on leaving; pause
   silences everything; an episode heard to the end is marked, and the next
   one follows; nothing is graded. The spoken commands and the big keys are
   drivevoice.test.js. */

/* The drive's English is bought clips now (enclips.test.js holds that); this
   file checks what is said and in what order, which it reads off the phone's
   voice, so the English here is the phone's. */
jest.mock("../src/wordaudio", () => ({ ...jest.requireActual("../src/wordaudio"), EN_CLIPS: {}, enClip: () => null }));

import React from "react";
import { render, screen, fireEvent, act, waitFor, within } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { DriveList, DriveEpisode, episodes, ownPlaylist, driveLines, hubs, sentenceEpisodes, trimmed, recommendHubs,
         hubWords, RECOMMEND_N } from "../src/screens/Drive";
import { L, STAGES, DRIVE_SKIP, unitById } from "../src/data";
import { EPISODE_WORDS, DRIVE_DEFAULTS, DRIVE_RATES } from "@core/drive";
import { fold } from "@core/util";

const base = { v: 9, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {},
  speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"] };
const nav = { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn() };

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

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear(); nav.navigate.mockClear();
  global.__spoke = []; global.__players = []; global.__played = [];
});
afterEach(async () => { await flushState(); });

it("ends a pause on the carrier's native ticks, with no timer firing (the screen locked)", async () => {
  const audio = require("../src/audio");
  await audio.startCarrier("asset", "Drive", () => {});
  const carrier = global.__players[global.__players.length - 1];
  let now = 1_000_000;
  const realNow = Date.now;
  Date.now = () => now;
  const realSetInterval = global.setInterval;
  global.setInterval = () => 0;               // background: JS timers do not fire
  try {
    let over = false;
    audio.waitMs(2600).then(() => { over = true; });
    now += 1000; carrier.__emit({ playing: true, currentTime: 1 });
    await Promise.resolve();
    expect(over).toBe(false);
    now += 2000; carrier.__emit({ playing: true, currentTime: 3 });
    await Promise.resolve(); await Promise.resolve();
    expect(over).toBe(true);
  } finally {
    Date.now = realNow; global.setInterval = realSetInterval;
    audio.stopCarrier();
  }
});

it("cuts the course into episodes chapter by chapter, of named groups", () => {
  const eps = episodes();
  expect(eps[0].chapter).toBe(1);
  expect(eps[eps.length - 1].chapter).toBe(STAGES.length);
  // Episode 1 opens on chapter 1's first group; no episode straddles two chapters.
  expect(eps[0].groups[0].name).toBe(STAGES[0].core.gr[0][0]);
  expect(eps.every((e) => e.groups.every((g) => g.chapter === e.chapter))).toBe(true);
  expect(new Set(eps.map((e) => e.chapter)).size).toBe(STAGES.length);
  expect(eps.every((e) => e.words <= 2 * EPISODE_WORDS)).toBe(true);
});

it("offers sentence drives towards each unit's video and each part of the film", async () => {
  const { sentenceEpisodes } = require("../src/screens/Drive");
  const { DRIVE_SENTENCES } = require("@core/drive");
  const eps = sentenceEpisodes();
  const first = eps.find((e) => e.id === "v:core1:1");
  // A few sentences a drive, in the video's order, each with words to teach.
  expect(first.videoId).toBe(STAGES[0].core.v.id);
  // A lesson drive may have words and no sentence; a video's or a film's always has sentences.
  expect(eps.every((e) => (e.lesson || e.targets.length >= 1) && (e.film || e.targets.length <= DRIVE_SENTENCES))).toBe(true);
  expect(first.targets.every((s) => s.ru && s.en && s.words.every((w) => w.kind === "word" && w.en))).toBe(true);
  expect(eps.filter((e) => e.film === "brat").length).toBeGreaterThan(0);
  // The episode screen: the video it works towards and its sentences, before play.
  await openEpisode("v:core1:1");
  expect(await screen.findByTestId("drive-title")).toHaveTextContent(new RegExp(STAGES[0].core.name));
  expect(within(screen.getByTestId("drive-targets")).getByText(first.targets[0].ru)).toBeTruthy();
  expect(screen.getByTestId("drive-length")).toHaveTextContent(/sentences? · about \d+ min/);
  // Played: the sentence is heard first, labelled as the one being built.
  await act(async () => { fireEvent.press(screen.getByTestId("drive-play")); });
  expect(await screen.findByTestId("drive-group", {}, { timeout: 5000 })).toHaveTextContent(/Sentence 1 of/);
  expect(screen.getByTestId("drive-ru")).toHaveTextContent(first.targets[0].ru);
});

it("makes today's drive: review from the cards, the chapter, something new, and not yesterday's again", async () => {
  const { personalTargets, PERSONAL_SENTENCES, playlistOf, sentenceEpisodes, driveLines } = require("../src/screens/Drive");
  const { digestible } = require("@core/drive");
  // A learner with no cards still has a drive: the easiest lines of chapter 1.
  const blank = personalTargets(base);
  expect(blank.length).toBe(PERSONAL_SENTENCES);
  expect(blank.every((s) => s.from !== "review")).toBe(true);
  // Every line a drive may use is one short thing one person says.
  expect(driveLines().length).toBeGreaterThan(500);
  expect(driveLines().every((l) => digestible(l.ru) && l.en)).toBe(true);
  expect(digestible("Нет, он не капитан, он профессор.")).toBe(false);
  expect(digestible("Том не хочет идти в школу.")).toBe(false);
  expect(digestible("Я не знаю.")).toBe(true);
  const now = Date.now();
  const card = (dueAt) => ({ recognise: { s: 3, d: 5, state: 2, reps: 4, lapses: 0, dueAt, lastAt: now - 5 * 86400000 } });
  // The words of chapter 1's video sentences, one of them long overdue, one set aside.
  const words = [...new Set(sentenceEpisodes().filter((e) => e.chapter === 1).flatMap((e) => e.targets.flatMap((s) => s.words.map((w) => w.b))))];
  expect(words.length).toBeGreaterThan(6);
  const seen = Object.fromEntries(words.map((b, k) => [b, card(now - (k + 1) * 3600000)]));
  const late = words[3], aside = words[4];
  seen[late] = card(now - 90 * 86400000);
  const st = { ...base, seen, lowPriority: { [aside]: now } };
  const targets = personalTargets(st, now);
  expect(targets.length).toBeGreaterThan(0);
  expect(targets.length).toBeLessThanOrEqual(PERSONAL_SENTENCES);
  expect(new Set(targets.map((s) => s.ru)).size).toBe(targets.length);
  // The first sentence uses the most overdue card, which is taught before its other words.
  expect(targets[0].words.find((w) => w.want).b).toBe(late);
  expect(targets.every((s) => s.ru && s.en)).toBe(true);
  // A card set aside as low priority brings no sentence of its own.
  expect(targets.some((s) => (s.words.find((w) => w.want) || {}).b === aside)).toBe(false);
  expect(playlistOf(st, "mine").title).toBe("Today");
  // The mix: cards under review first, then the chapter, then something ahead.
  expect(targets.filter((s) => s.from === "review").length).toBeGreaterThan(0);
  expect(targets.some((s) => s.from !== "review")).toBe(true);
  // No two sentences of a block are a word apart, or lead on the same rarest word.
  expect(new Set(targets.map((s) => s.rare)).size).toBe(targets.length);
  // Tomorrow: what was driven today is passed over.
  const { today } = require("@core/util");
  const heard = Object.fromEntries(targets.map((s) => [s.ru, today()]));
  const tomorrow = personalTargets({ ...st, driveHeard: heard }, now);
  expect(tomorrow.length).toBe(PERSONAL_SENTENCES);
  expect(tomorrow.some((s) => heard[s.ru] !== undefined)).toBe(false);
  // The drive runs on: the next round leaves out what this sitting has driven.
  const next = personalTargets(st, now, new Set(targets.map((s) => s.ru)));
  expect(next.some((s) => targets.some((x) => x.ru === s.ru))).toBe(false);
});

it("leaves out what is mastered or set aside, when asked to", () => {
  const { trimmed, sentenceEpisodes } = require("../src/screens/Drive");
  const now = Date.now();
  const held = { recognise: { s: 900, d: 3, state: 2, reps: 30, lapses: 0, dueAt: now + 90 * 86400000, lastAt: now - 86400000 },
                 ru2en: { s: 900, d: 3, state: 2, reps: 9 }, en2ru: { s: 900, d: 3, state: 2, reps: 9 },
                 forms: { s: 900, d: 3, state: 2, reps: 9 }, usage: { s: 900, d: 3, state: 2, reps: 9 } };
  const ep = episodes()[0];
  const [a, b, c] = ep.groups[0].items;
  const st = { ...base, seen: { [a.b]: held }, lowPriority: { [b.b]: now } };
  const words = (list) => list.groups.flatMap((g) => g.items.map((it) => it.b));
  // Set aside is always out; mastered only with the option on.
  expect(words(trimmed(st, ep, true))).not.toContain(a.b);
  expect(words(trimmed(st, ep, true))).not.toContain(b.b);
  expect(words(trimmed(st, ep, true))).toContain(c.b);
  expect(words(trimmed(st, ep, false))).toContain(a.b);
  expect(words(trimmed(st, ep, false))).not.toContain(b.b);
  /* Well learned is the card's own memory, not the score a word shows: a
     word whose cases nobody has drilled shows about half, and was never
     skipped (the owner, 2026-11-30). */
  const cardOnly = { recognise: held.recognise };
  expect(words(trimmed({ ...base, seen: { [a.b]: cardOnly } }, ep, true))).not.toContain(a.b);
  const fresh = { recognise: { ...held.recognise, s: 1, reps: 2 } };
  expect(words(trimmed({ ...base, seen: { [a.b]: fresh } }, ep, true))).toContain(a.b);
  // A sentence drive: a sentence set aside goes whole, a mastered word is not taught.
  const sd = sentenceEpisodes().find((e) => e.targets.length > 1 && e.targets[1].words.length > 0);
  const w = sd.targets[1].words[0];
  const cut = trimmed({ ...base, seen: { [w.b]: held }, lowPriority: { [sd.targets[0].ru]: now } }, sd, true);
  expect(cut.targets.map((s) => s.ru)).not.toContain(sd.targets[0].ru);
  expect(cut.targets.find((s) => s.ru === sd.targets[1].ru).words.map((x) => x.b)).not.toContain(w.b);
});

it("keeps the learner's own playlists: studied words weakest first, trouble words, a chapter's learned words", () => {
  expect(ownPlaylist(base, "studied")).toEqual([]);
  expect(ownPlaylist(base, "learned:1")).toEqual([]);
  const words = STAGES[0].core.gr[0][2].map((i) => L[i].b).concat(STAGES[0].core.gr[1][2].map((i) => L[i].b));
  const now = Date.now();
  const card = (s) => ({ recognise: { s, d: 5, state: 2, reps: 9, lapses: 0, dueAt: now + 86400000, lastAt: now } });
  const seen = Object.fromEntries(words.map((w, k) => [w, card(k < 3 ? 0.5 : 300)]));
  const studied = ownPlaylist({ ...base, seen }, "studied");
  expect(studied.length).toBeGreaterThan(0);
  expect(studied.every((g) => g.items.every((it) => seen[it.b]))).toBe(true);
  expect(studied[0].score).toBeLessThanOrEqual(studied[studied.length - 1].score);
  const trouble = ownPlaylist({ ...base, seen, pinned: [words[0]] }, "trouble");
  expect(trouble.flatMap((g) => g.items.map((it) => it.b))).toContain(words[0]);
  // What you have learned of chapter 1, in the course's order, every group kept.
  const learned = ownPlaylist({ ...base, seen }, "learned:1");
  expect(learned.length).toBe(2);
  expect(learned.every((g) => g.chapter === 1 && g.items.every((it) => seen[it.b]))).toBe(true);
  expect(ownPlaylist({ ...base, seen }, "learned:2")).toEqual([]);
});

/* The library as designed (2026-12-02): four round actions, then every
   episode as a cover — a unit's goal video, the hub its drives prepare for —
   in route order, then the films. */
it("opens on four actions and the episodes as covers, easiest first", async () => {
  await seed();
  const first = await render(<SessionProvider><DriveList navigation={nav} /></SessionProvider>);
  await screen.findByTestId("drive-hubs");
  const all = hubs();
  expect(all[0].unit).toBe("core1");
  expect(screen.getAllByTestId(/^drive-hub-[^-]+$/).length).toBe(all.length);
  // Every unit with drives is one hub, and every lesson and video drive sits in one.
  const lessonsAndVideos = all.flatMap((h) => h.tracks).filter((e) => !e.scene && !e.review);
  expect(lessonsAndVideos.length).toBe(sentenceEpisodes().filter((e) => !e.film).length);
  // A hub's tracks: the scene heard first, its lessons, the video's own lines,
  // and everything once more last.
  const core1 = all[0].tracks;
  expect(core1[0].id).toBe("s:core1:1");
  expect(core1[1].id).toBe("l:core1:1");
  expect(core1[core1.length - 2].id).toMatch(/^v:core1:/);
  expect(core1[core1.length - 1].id).toBe("r:core1:1");
  // The scene is the video's own lines; the review every sentence the tracks built, once.
  const video = core1.filter((e) => /^v:/.test(e.id)).flatMap((e) => e.targets.map((s) => s.ru));
  expect(core1[0].targets.map((s) => s.ru)).toEqual(video);
  const review = core1[core1.length - 1].targets.map((s) => s.ru);
  expect(new Set(review).size).toBe(review.length);
  expect(review).toEqual(expect.arrayContaining(video));
  // No tabs, no chapter rows: the word drives are behind Review.
  expect(screen.queryByTestId("drive-tabs")).toBeNull();
  expect(screen.queryByTestId("drive-sentences-chapter-1")).toBeNull();
  // Where the learner is: the first hub, outlined, with nothing done no badge.
  expect(screen.queryByTestId("drive-hub-core1-cover-badge")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-resume")); });
  expect(nav.navigate).toHaveBeenCalledWith("DriveEpisode", { id: "s:core1:1" });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-hub-core1")); });
  expect(nav.navigate).toHaveBeenCalledWith("Drive", { tab: "sentences", hub: "core1" });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-film-brat")); });
  expect(nav.navigate).toHaveBeenCalledWith("Drive", { tab: "sentences", film: "brat" });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-review")); });
  expect(nav.navigate).toHaveBeenCalledWith("Drive", { tab: "words" });
  first.unmount();
});

it("the scene is heard, nothing asked; everything once more asks each built sentence once, in the direction chosen", () => {
  const { sceneScript, recallScript } = require("@core/drive");
  const a = { ru: "Это мой брат.", en: "This is my brother." }, b = { ru: "Где мама?", en: "Where is mum?" };
  const scene = sceneScript([a, b]);
  // No pause asks for an answer: it is listening.
  expect(scene.some((s) => s.t === "gap" && s.answer)).toBe(false);
  // Each line with its meaning, then each once more in Russian alone.
  expect(scene.filter((s) => s.t === "ru").map((s) => s.text)).toEqual([a.ru, b.ru, a.ru, b.ru]);
  expect(scene.filter((s) => s.t === "en").map((s) => s.text)).toEqual([a.en, b.en]);
  // Interleaved across tracks, a sentence two tracks share asked once.
  const say = recallScript([[a, b], [a]], { direction: "say" });
  expect(say.filter((s) => s.t === "gap" && s.answer).map((s) => s.answer)).toEqual([a.ru, b.ru]);
  const hear = recallScript([[a], [b]], { direction: "hear" });
  expect(hear.filter((s) => s.t === "ru").map((s) => s.text)).toEqual([a.ru, b.ru]);
  expect(hear.findIndex((s) => s.t === "ru")).toBeLessThan(hear.findIndex((s) => s.t === "en"));
});

it("the episode's scene opens and plays from the player", async () => {
  const hub = hubs()[0];
  const view = await openEpisode(hub.tracks[0].id);
  expect(await screen.findByTestId("drive-title")).toHaveTextContent(/Hear the scene/);
  expect(screen.getByTestId("drive-play")).toBeTruthy();
  view.unmount();
});

/* The owner, 2026-12-03: a word answered right again and again "should still
   be related to the theme" when it is swapped. */
it("swaps a word held for three drives for another of the same unit, the same group first", () => {
  const lesson = sentenceEpisodes().find((e) => e.lesson && e.groups.some((g) => g.items.length >= 2));
  const g = lesson.groups.find((x) => x.items.length >= 2);
  const out = g.items[0];
  const t = trimmed({ ...base, driveKnown: { [out.b]: 3 } }, lesson, true);
  const all = t.groups.flatMap((x) => x.items);
  expect(all.some((it) => it.b === out.b)).toBe(false);
  const swapped = all.filter((it) => it.swapped);
  expect(swapped.length).toBe(1);
  // From the drive's own unit, and not a word the drive already had.
  const unit = unitById(lesson.id.split(":")[1]);
  expect(unit.gr.some(([, , ws]) => ws.includes(swapped[0].i))).toBe(true);
  expect(lesson.groups.flatMap((x) => x.items).some((it) => it.b === swapped[0].b)).toBe(false);
  // Under two, or with "Skip what I know well" off, nothing changes.
  expect(trimmed({ ...base, driveKnown: { [out.b]: 2 } }, lesson, true).groups.flatMap((x) => x.items).map((it) => it.b))
    .toEqual(lesson.groups.flatMap((x) => x.items).map((it) => it.b));
  expect(trimmed({ ...base, driveKnown: { [out.b]: 3 } }, lesson, false).groups.flatMap((x) => x.items).some((it) => it.swapped)).toBe(false);
});

/* "Recommend episodes based on the users familiarity with the words". */
it("recommends the episodes partway known, none to a learner who knows no words", () => {
  expect(recommendHubs(base)).toEqual([]);
  const all = hubs();
  const now = Date.now();
  const held = { recognise: { s: 400, d: 3, state: 2, reps: 9, lapses: 0, dueAt: now + 86400000 * 200, lastAt: now } };
  // Three in five of the second episode's words known, every word of the first, none elsewhere.
  const second = hubWords(all[1]), first = hubWords(all[0]);
  const seen = Object.fromEntries(first.concat(second.slice(0, Math.round(second.length * 0.6))).map((b) => [b, held]));
  const picks = recommendHubs({ ...base, seen });
  expect(picks.length).toBeLessThanOrEqual(RECOMMEND_N);
  expect(picks[0].h.unit).toBe(all[1].unit);
  expect(picks[0].known).toBeGreaterThan(0);
  // A finished episode is not recommended.
  const done = Object.fromEntries(all[1].tracks.map((e) => [e.id, 1]));
  expect(recommendHubs({ ...base, seen, driveDone: done }).some((x) => x.h.unit === all[1].unit)).toBe(false);
});

it("draws the recommendations above the episodes, with how many words are known", async () => {
  const all = hubs();
  const now = Date.now();
  const held = { recognise: { s: 400, d: 3, state: 2, reps: 9, lapses: 0, dueAt: now + 86400000 * 200, lastAt: now } };
  const second = hubWords(all[1]);
  await seed({ seen: Object.fromEntries(second.slice(0, Math.round(second.length * 0.6)).map((b) => [b, held])) });
  const v = await render(<SessionProvider><DriveList navigation={nav} /></SessionProvider>);
  await screen.findByTestId("drive-for-you");
  expect(screen.getByTestId(`drive-for-you-${all[1].unit}-known`)).toHaveTextContent(/of \d+ words known/);
  await act(async () => { fireEvent.press(screen.getByTestId(`drive-for-you-${all[1].unit}`)); });
  expect(nav.navigate).toHaveBeenCalledWith("Drive", { tab: "sentences", hub: all[1].unit });
  v.unmount();
});

it("the direction action picks a direction the drives keep", async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({ list: [{ id: "p1", name: "J", avatar: "yuri", placed: null }], active: "p1" }));
  const v = await render(<SessionProvider><DriveList navigation={nav} /></SessionProvider>);
  await screen.findByTestId("drive-hubs");
  // Unchosen, it says so; one press chooses English → Russian, the next flips it.
  expect(screen.getByText("Direction")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-direction")); });
  expect(screen.getByText("EN → RU")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-direction")); });
  expect(screen.getByText("RU → EN")).toBeTruthy();
  v.unmount();
});

it("an episode lists its tracks on one line, marks the next, and ends on watching it", async () => {
  await seed();
  const hub = hubs()[0];
  const a = await render(<SessionProvider><DriveList navigation={nav} route={{ params: { hub: hub.unit, tab: "sentences" } }} /></SessionProvider>);
  await screen.findByTestId("drive-hub-title");
  for (const e of hub.tracks) expect(screen.getByTestId(`drive-track-${e.id}`)).toBeTruthy();
  expect(screen.getByTestId(`drive-track-${hub.tracks[0].id}-next`)).toBeTruthy();
  expect(screen.getAllByTestId(/^drive-track-.+-todo$/).length).toBe(hub.tracks.length - 1);
  expect(screen.getByTestId("drive-hub-continue")).toHaveTextContent("Continue · track 1");
  await act(async () => { fireEvent.press(screen.getByTestId("drive-hub-continue")); });
  expect(nav.navigate).toHaveBeenCalledWith("DriveEpisode", { id: hub.tracks[0].id });
  await act(async () => { fireEvent.press(screen.getByTestId(`drive-track-${hub.tracks[1].id}`)); });
  expect(nav.navigate).toHaveBeenCalledWith("DriveEpisode", { id: hub.tracks[1].id });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-track-watch")); });
  expect(nav.navigate).toHaveBeenCalledWith("Immerse", expect.objectContaining({ screen: "VideoSummary",
    params: { videoId: hub.videoId } }));
  a.unmount();
});

/* One render a test: a second render after an unmount in the same test left
   the later tests in this file drawing into a dead root (§23). */
it("an episode with its first track done continues at the second", async () => {
  const hub = hubs()[0];
  await seed({ driveDone: { [hub.tracks[0].id]: 1 } });
  const a = await render(<SessionProvider><DriveList navigation={nav} route={{ params: { hub: hub.unit, tab: "sentences" } }} /></SessionProvider>);
  await screen.findByTestId("drive-hub-title");
  expect(screen.getByTestId(`drive-track-${hub.tracks[0].id}-done`)).toBeTruthy();
  expect(screen.getByTestId("drive-hub-continue")).toHaveTextContent("Continue · track 2");
  a.unmount();
});

it("the grid counts the tracks an episode has left", async () => {
  const hub = hubs()[0];
  await seed({ driveDone: { [hub.tracks[0].id]: 1 } });
  const b = await render(<SessionProvider><DriveList navigation={nav} /></SessionProvider>);
  await screen.findByTestId("drive-hubs");
  expect(screen.getByTestId(`drive-hub-${hub.unit}-cover-badge`)).toHaveTextContent(String(hub.tracks.length - 1));
  b.unmount();
});

it("a chapter's words and a film's parts are screens of their own", async () => {
  await seed();
  const eps = episodes().filter((e) => e.chapter === 1);
  const b = await render(<SessionProvider><DriveList navigation={nav} route={{ params: { chapter: 1, tab: "words" } }} /></SessionProvider>);
  await screen.findByTestId(`drive-episode-${eps[0].id}`);
  expect(screen.getAllByTestId(/^drive-episode-/).length).toBe(eps.length);
  b.unmount();
});

it("plays the English first, holds the lock screen, pauses everything, and lets go on leaving", async () => {
  const view = await openEpisode(1);
  expect(await screen.findByTestId("drive-title")).toHaveTextContent(/Episode 1/);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  // The first item shows after the carrier opens and the group's name is said.
  const en = await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  await waitFor(() => expect(global.__spoke.length).toBeGreaterThan(2));
  expect(global.__spoke[0]).toBe(screen.getByTestId("drive-group").props.children);
  // What is asked, said before it (2026-12-04), then the English.
  expect(global.__spoke[1]).toBe("Translate");
  expect(global.__spoke[2]).toBe(en.props.children);
  const carrier = global.__players[0];
  expect(carrier.loop).toBe(true);
  expect(carrier.sounding).toBe(true);
  // A loading status before it has played is not a lock-screen pause.
  await act(async () => { carrier.__emit({ playing: false, isLoaded: false }); });
  expect(screen.getByTestId("drive-play").props.accessibilityLabel).toBe("Pause");
  // The lock screen's pause, once it has played, is one; its play resumes.
  await act(async () => { carrier.__emit({ playing: false }); });
  expect(screen.getByTestId("drive-play").props.accessibilityLabel).toBe("Play");
  await act(async () => { carrier.__emit({ playing: true }); });
  expect(screen.getByTestId("drive-play").props.accessibilityLabel).toBe("Pause");

  await act(async () => { fireEvent.press(screen.getByTestId("drive-play")); });   // pause
  expect(global.__sounding()).toEqual([]);
  expect(screen.getByTestId("drive-play").props.accessibilityLabel).toBe("Play");

  await act(async () => { view.unmount(); });
  expect(carrier.freed).toBe(true);
  // Practice, not a claim: nothing was graded.
  const saved = await global.__db.saved("p1");
  expect(Object.keys((saved && saved.seen) || {})).toEqual([]);
});

/* Last in the file: a sheet opened in a test leaves the next test's tree
   undrawn (§30by's trap), so nothing renders after this one. */
it("keeps its options", async () => {
  await seed();
  await render(<SessionProvider><DriveList navigation={nav} /></SessionProvider>);
  await global.__openOptions();
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-opt-direction")); });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-opt-direction-opt-hear")); });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-opt-next")); });
  await flushState();
  const saved = await global.__db.saved("p1");
  expect(saved.drivePrefs).toMatchObject({ direction: "hear", next: false });
  await act(async () => { fireEvent.press(screen.getByTestId("drive-apply")); });
});

/* The owner, 2026-12-02: "«Что ты за человек!»… unimportant and sounds weird",
   and "it speaks a little too fast". A sentence the drive review passed over
   is never built towards, and a fresh drive plays at the relaxed rate. */
test("a drive passes over the sentences judged not worth driving, and plays relaxed", () => {
  expect(DRIVE_SKIP.size).toBeGreaterThan(100);
  expect(DRIVE_SKIP.has(fold("Что ты за человек!"))).toBe(true);
  for (const l of driveLines()) expect(DRIVE_SKIP.has(fold(l.ru))).toBe(false);
  expect(DRIVE_DEFAULTS.speed).toBe("relaxed");
  expect(DRIVE_RATES.relaxed).toBeLessThan(1);
});
/* The owner, 2026-12-02: "with drive I think we really need to focus on having
   more useful prompts that are consistent with lesson plans and with videos".
   A unit's drives are its lessons in order, then its video; each lesson drive
   teaches that lesson's words and builds towards sentences that use them; and
   no sentence is driven twice anywhere in the course. */
test("drives follow the lessons, then the video, and never repeat a sentence", () => {
  const { sentenceEpisodes, scriptOf } = require("../src/screens/Drive");
  const { lessonWords, lessonCount } = require("../src/data");
  const eps = sentenceEpisodes().filter((e) => !e.film);
  const u = STAGES[0].core;
  const mine = eps.filter((e) => e.title === u.name);
  const ids = mine.map((e) => e.id);
  expect(ids.slice(0, lessonCount(u))).toEqual(Array.from({ length: lessonCount(u) }, (_, i) => `l:${u.id}:${i + 1}`));
  expect(ids.slice(lessonCount(u)).every((id) => id.startsWith("v:"))).toBe(true);
  const first = mine[0];
  const own = new Set(lessonWords(u, 0));
  expect(first.groups.flatMap((g) => g.items.map((it) => it.i)).every((i) => own.has(i))).toBe(true);
  for (const e of eps.filter((x) => x.lesson)) {
    const lesson = new Set(lessonWords(STAGES.flatMap((s) => [s.core].concat(s.branches)).find((v) => e.id.startsWith(`l:${v.id}:`)), e.part - 1));
    for (const t of e.targets) expect(t.words.some((w) => lesson.has(w.i))).toBe(false);   // not taught twice
  }
  const all = eps.flatMap((e) => e.targets.map((t) => t.ru));
  expect(new Set(all).size).toBe(all.length);
  // Played: the lesson's words first, then its sentences.
  const script = scriptOf(first, [], {});
  const firstSentence = script.findIndex((s) => s.t === "group" && /^Sentence/.test(s.name));
  const lastWord = script.map((s, k) => (s.t === "mark" && s.item.kind === "word" && own.has(s.item.i) ? k : -1)).filter((k) => k >= 0).pop();
  if (first.targets.length) expect(lastWord).toBeLessThan(firstSentence);
});
/* Found on the emulator: a lesson drive opened as "Nothing to play here yet",
   because the episode screen looked ids up by their `v:`/`f:` prefix alone. */
test("a lesson drive opens and plays from the episode screen", async () => {
  const view = await openEpisode("l:core1:1");
  expect(await screen.findByTestId("drive-title")).toHaveTextContent(new RegExp(STAGES[0].core.name));
  expect(screen.getByTestId("drive-play")).toBeTruthy();
  view.unmount();
});
/* The owner, 2026-12-02: "make the user select English to Russian or vice
   versa", and "rather than the delay before revealing the correct answer…
   make it immediate". A profile with no pick (or the old "Both") is asked on
   the first Play; the pick is kept and the drive starts in it, the prompt and
   its answer on screen together. */
test("the first Play asks for a direction, keeps it, and shows the answer with the prompt", async () => {
  const view = await openEpisode(1, { drivePrefs: { direction: "mix" } });
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  expect(screen.getByTestId("drive-direction-pick")).toBeTruthy();
  expect(global.__players.length).toBe(0);                      // nothing plays before the pick
  await act(async () => { fireEvent.press(screen.getByTestId("drive-direction-hear")); });
  await screen.findByTestId("drive-en", {}, { timeout: 5000 });
  expect(screen.getByTestId("drive-ru")).toBeTruthy();           // no waiting for the answer
  await flushState();
  const saved = await global.__db.saved("p1");
  expect(saved.drivePrefs.direction).toBe("hear");
  view.unmount();
});