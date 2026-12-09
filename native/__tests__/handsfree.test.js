/* Hands-free flashcards (the owner, 2026-12-08: "a flashcard specific drive
   mode. This will wait after each card is presented for the user to give the
   verbal self assessment"). The card is read, turned, read again, and graded
   by what is said — through the same grade as the buttons — and nothing is
   graded for the learner. */

import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Study from "../src/screens/Study";
import { SCHEMA_VERSION } from "@core/state";

// The English is read off the phone's voice here, so it can be counted.
jest.mock("../src/wordaudio", () => ({ ...jest.requireActual("../src/wordaudio"), EN_CLIPS: {}, enClip: () => null }));
jest.setTimeout(40000);

const nav = { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn(), addListener: () => () => {} };
const base = { v: SCHEMA_VERSION, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {},
               flash: ["recognise"], cardKinds: ["words"], dev: false, streak: 0 };

async function open(words) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify(base));
  await render(<SessionProvider><Study navigation={nav}
    route={{ params: { round: "list", words, title: "Hands" } }} /></SessionProvider>);
  await screen.findByText("Show");
}
const ear = () => global.__stt.calls.length;
const say = (transcript) => act(async () => {
  global.__stt.emit("result", { results: [{ transcript, confidence: 0.9 }], isFinal: true });
});
/* Front up: anything said turns the card, and then it waits for the grade. */
async function toBack() {
  await waitFor(() => expect(screen.getByTestId("hands-status").props.children).toMatch(/answer/), { timeout: 12000 });
  await say("next");
  await waitFor(() => expect(screen.getByTestId("hands-status").props.children).toMatch(/good/), { timeout: 12000 });
}

beforeEach(async () => {
  await flushState();
  await AsyncStorage.clear();
  global.__stt.reset();
  global.__spoke = [];
  jest.clearAllMocks();
});
afterEach(async () => { await flushState(); });

it("reads the card, waits for anything said, turns it, and grades it by what is said", async () => {
  await open(["город", "хотеть"]);
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
  // Front up, it waits for speech, and does not turn by itself.
  await waitFor(() => expect(screen.getByTestId("hands-status").props.children).toMatch(/answer/), { timeout: 10000 });
  expect(global.__stt.calls[ear() - 1].lang).toBe("en-US");
  await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
  expect(screen.queryByTestId("grade-3")).toBeNull();
  // Whatever is said, the answer comes.
  await say("city");
  await screen.findByTestId("grade-3", {}, { timeout: 10000 });
  await waitFor(() => expect(screen.getByTestId("hands-status").props.children).toMatch(/good/), { timeout: 10000 });
  expect(global.__stt.calls[ear() - 1].lang).toBe("en-US");
  // Nothing graded while it waits.
  await flushState();
  expect(((await global.__db.saved("p1")) || {}).seen || {}).not.toHaveProperty("город");
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: "good", confidence: 0.9 }], isFinal: true }); });
  await waitFor(async () => {
    await flushState();
    expect((await global.__db.saved("p1")).seen["город"]).toBeTruthy();
  }, { timeout: 8000 });
  // On to the next card, front up again.
  await screen.findByText("Show", {}, { timeout: 8000 });
});

/* "The scoring and results count exactly as that would for any flash card":
   a spoken "good" leaves the card, the log and the day's count as the Good
   button does. */
it("a spoken grade counts exactly as the button", async () => {
  const strip = (c) => ({ state: c.state, s: Math.round(c.s * 1000), d: Math.round(c.d * 1000), reps: c.reps, lapses: c.lapses });
  const outcome = async () => {
    await flushState();
    const saved = await global.__db.saved("p1");
    const log = await global.__db.log("p1");
    return { card: strip(saved.seen["город"].recognise), goal: saved.goal && saved.goal.done,
             log: log.filter((r) => r.word === "город").map((r) => [r.grade, r.source, r.direction]) };
  };
  await open(["город"]);
  await act(async () => { fireEvent.press(screen.getByText("Show")); });
  await act(async () => { fireEvent.press(screen.getByTestId("grade-3")); });
  const byButton = await outcome();

  await flushState(); await AsyncStorage.clear(); global.__stt.reset();
  await open(["город"]);
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
  await toBack();
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: "good", confidence: 0.9 }], isFinal: true }); });
  await waitFor(async () => {
    await flushState();
    expect((await global.__db.saved("p1")).seen["город"]).toBeTruthy();
  }, { timeout: 8000 });
  expect(await outcome()).toEqual(byButton);
  expect(byButton.log).toEqual([[3, "study", "recognise"]]);
});

it("asks again when what it heard is not an answer, and repeats on request", async () => {
  await open(["город"]);
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
  await toBack();
  const english = global.__spoke.length;
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: "banana", confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(global.__spoke).toContain("Again, hard, good, or easy?"), { timeout: 8000 });
  expect(screen.getByTestId("hands-heard").props.children).toMatch(/banana/);
  // "Repeat": the back read once more, and still nothing graded.
  await waitFor(() => expect(screen.getByTestId("hands-status").props.children).toMatch(/good/), { timeout: 8000 });
  const before = global.__spoke.length;
  await act(async () => { global.__stt.emit("result", { results: [{ transcript: "repeat", confidence: 0.9 }], isFinal: true }); });
  await waitFor(() => expect(global.__spoke.length).toBeGreaterThan(before), { timeout: 8000 });
  expect(global.__spoke[before]).toBe(global.__spoke[english - 1]);
  await flushState();
  expect(((await global.__db.saved("p1")) || {}).seen || {}).not.toHaveProperty("город");
});

it("switching it off puts the microphone down", async () => {
  await open(["город"]);
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
  await toBack();
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
  expect(screen.queryByTestId("hands-line")).toBeNull();
  const n = ear();
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
  expect(ear()).toBe(n);
});
