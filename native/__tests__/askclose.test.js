/* Closing the sparkle's sheet puts the voice down whole (src/converse.js
 * `stop`, src/askai.js). The header's button stays mounted when its sheet
 * closes, so nothing ended a spoken turn still waiting on the model: its
 * reply was read aloud over whatever screen the learner had gone back to.
 */
import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";

jest.mock("../src/lib/feedback", () => ({
  ...jest.requireActual("../src/lib/feedback"),
  config: jest.fn(() => ({ url: "x", base: "x", token: "t" })),
  ask: jest.fn(),
}));
jest.mock("../src/about", () => ({
  ...jest.requireActual("../src/about"),
  screenAbout: jest.fn(() => ({ screen: "Cards", title: "Study", params: {},
    question: { kind: "word card", word: "книга", step: "1 of 5" } })),
}));
const fb = require("../src/lib/feedback");
const { AskButton } = require("../src/askai");

const press = async (id) => act(async () => { fireEvent.press(await screen.findByTestId(id)); });
const says = async (text) => act(async () => {
  global.__stt.emit("result", { isFinal: true, results: [{ transcript: text, confidence: 0.9 }] });
});
const pause = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear();
  fb.ask.mockReset();
  if (global.__stt) global.__stt.reset();
  global.__spoke = []; global.__spokeOpts = [];
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ v: 10, seen: {}, trouble: {}, pinned: [], sets: [],
    drills: {}, unit: {}, speech: { attempts: [], tagCounts: {} } }));
});
afterEach(async () => { await flushState(); });

it("a reply that lands after the sheet is closed is not read aloud, and the microphone stays down", async () => {
  let answer;
  fb.ask.mockImplementation(() => new Promise((res) => {
    answer = () => res({ ok: true, answer: "Yes. Now say «я читаю книгу»." });
  }));
  await render(<SessionProvider><AskButton /></SessionProvider>);
  await press("ask-button");
  await press("ask-converse");
  await says("what case is this");
  await pause(1700);                                   // the pause that ends a turn (speech.js SILENCE_MS)
  await waitFor(() => expect(fb.ask).toHaveBeenCalledTimes(1));
  const listened = global.__stt.calls.length;

  await press("sheet-backdrop");                       // closed with the answer still on its way
  expect(screen.queryByTestId("ask-sheet")).toBeNull();
  await act(async () => { answer(); });
  await pause(500);
  expect(global.__spoke).toEqual([]);
  expect(global.__stt.calls.length).toBe(listened);    // and the loop did not reopen the microphone
});
