/* Hands-free flashcards, the sounds and the wait (the owner, 2026-12-09):
   Again and Hard take the wrong-answer sound, Good and Easy the right one; the
   other three buttons fade while the chosen one pulses; and the microphone
   stays open until thirty seconds of nothing, the last seconds ticking down to
   the wrong-answer sound. The wait is cut to three seconds here. */

import React from "react";
import { StyleSheet } from "react-native";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Study from "../src/screens/Study";
import { SCHEMA_VERSION } from "@core/state";

jest.mock("../src/wordaudio", () => ({ ...jest.requireActual("../src/wordaudio"), EN_CLIPS: {}, enClip: () => null }));
jest.mock("../src/audio", () => {
  const real = jest.requireActual("../src/audio");
  return { ...real, cue: jest.fn(() => true) };
});
jest.mock("@core/handsfree", () => ({
  ...jest.requireActual("@core/handsfree"), HANDS_TIMEOUT_MS: 3000, HANDS_TICKS: 2,
}));
jest.setTimeout(40000);

const { cue } = require("../src/audio");
const cues = () => cue.mock.calls.map((c) => c[0]);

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
  await act(async () => { fireEvent.press(screen.getByTestId("hands-free")); });
}
const say = (transcript) => act(async () => {
  global.__stt.emit("result", { results: [{ transcript, confidence: 0.9 }], isFinal: true });
});
const status = () => screen.getByTestId("hands-status").props.children;
const opacity = (g) => StyleSheet.flatten(screen.getByTestId(`grade-wrap-${g}`).props.style).opacity;

beforeEach(async () => {
  await flushState();
  await AsyncStorage.clear();
  global.__stt.reset();
  global.__spoke = [];
  jest.clearAllMocks();
});
afterEach(async () => { await flushState(); });

it("good and easy sound right, again and hard sound wrong, and the others fade", async () => {
  await open(["город", "хотеть"]);
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  await say("city");
  await waitFor(() => expect(status()).toMatch(/good/), { timeout: 12000 });
  await say("easy");
  await waitFor(() => expect(cues()).toContain("right"), { timeout: 8000 });
  expect(opacity(4)).toBe(1);
  expect(opacity(1)).toBeLessThan(0.5);
  expect(opacity(3)).toBeLessThan(0.5);
  // The next card: everything back in full, and a hard answer sounds wrong.
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  await say("I don't remember");
  await waitFor(() => expect(status()).toMatch(/good/), { timeout: 12000 });
  expect(opacity(1)).toBe(1);
  await say("hard");
  await waitFor(() => expect(cues()).toContain("wrong"), { timeout: 8000 });
  expect(cues().filter((c) => c === "right")).toHaveLength(1);
});

/* The owner, 2026-12-09: "It needs to wait for input… Maybe it plays auto
   after 30 seconds or something but if it hears input it should reveal the
   answer". Front up, the wait ends on the answer; the pause is the grade's. */
it("front up, silence ticks down and then gives the answer; nothing is graded", async () => {
  await open(["город"]);
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  // The card's own reading, come back through the microphone, turns nothing.
  await say("город");
  await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
  expect(screen.queryByTestId("grade-3")).toBeNull();
  await waitFor(() => expect(screen.getByTestId("grade-3")).toBeTruthy(), { timeout: 8000 });
  expect(cues().filter((c) => c === "tick")).toHaveLength(2);
  expect(cues()).not.toContain("wrong");
  await waitFor(() => expect(status()).toMatch(/good/), { timeout: 12000 });
});

it("waiting for the grade, silence ticks down the last seconds, then sounds wrong and stops", async () => {
  await open(["город"]);
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  await say("city");
  await waitFor(() => expect(status()).toMatch(/good/), { timeout: 12000 });
  // Silence ends an attempt; it listens again rather than giving up.
  const before = global.__stt.calls.length;
  await act(async () => { global.__stt.emit("error", { error: "no-speech", message: "" }); });
  await waitFor(() => expect(global.__stt.calls.length).toBeGreaterThan(before), { timeout: 4000 });
  expect(status()).toMatch(/good/);
  cue.mockClear();
  await waitFor(() => expect(status()).toMatch(/Stopped/), { timeout: 8000 });
  await waitFor(() => expect(cues()).toContain("wrong"), { timeout: 4000 });
  expect(cues().filter((c) => c === "tick")).toHaveLength(2);
  expect(cues().indexOf("wrong")).toBeGreaterThan(cues().lastIndexOf("tick"));
  // Nothing graded, and the microphone is down until Listen.
  const n = global.__stt.calls.length;
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
  expect(global.__stt.calls.length).toBe(n);
  await act(async () => { fireEvent.press(screen.getByTestId("hands-resume")); });
  await waitFor(() => expect(status()).toMatch(/good|Reading/), { timeout: 4000 });
});

/* The owner, 2026-12-09: "sometimes it only waits like a second or two for the
   self assessment". The first build counted four ended attempts as silence,
   and an engine that errors at once ends four attempts in a second. The wait
   is by the clock now, however fast the engine gives up. */
it("an engine that keeps giving up at once does not end the wait for the grade", async () => {
  await open(["город"]);
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  await say("city");
  await waitFor(() => expect(status()).toMatch(/good/), { timeout: 12000 });
  for (let i = 0; i < 6; i++) {
    await act(async () => { global.__stt.emit("error", { error: "no-speech", message: "" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 120)); });
  }
  expect(status()).toMatch(/good/);
  expect(cues()).not.toContain("wrong");
  await say("good");
  await waitFor(() => expect(cues()).toContain("right"), { timeout: 8000 });
});

it("noise is not an answer: an empty hearing does not turn the card", async () => {
  await open(["город"]);
  await waitFor(() => expect(status()).toMatch(/answer/), { timeout: 12000 });
  await say("  ");
  await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
  expect(screen.queryByTestId("grade-3")).toBeNull();
  expect(status()).toMatch(/answer/);
});
