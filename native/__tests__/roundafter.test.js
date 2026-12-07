/* A round handed in from a screen the learner is going back to ends on the
   way back (the owner, 2026-10-04: "After completing the flash cards for the
   video, the option should be to continue to video, not those other
   options"). Own file, per the note in screens.test.js. */

import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Study from "../src/screens/Study";
import { sessionFor } from "../src/studycards";
import { SCHEMA_VERSION } from "@core/state";
import { REVIEW, DAY } from "@core/scheduler";

const nav = { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn() };
const base = {
  v: SCHEMA_VERSION, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {},
  mined: {}, dev: true, xp: 0, streak: 0,
};

async function withProfile(ui, state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "monkeynaut", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, ...state }));
  return await render(<SessionProvider>{ui}</SessionProvider>);
}

beforeEach(async () => {
  await flushState();
  await AsyncStorage.clear();
  jest.clearAllMocks();
});
afterEach(async () => { await flushState(); });

async function playThrough(n) {
  for (let k = 0; k < n; k++) {
    await act(async () => { fireEvent.press(await screen.findByText("Show")); });
    await act(async () => { fireEvent.press(screen.getByTestId("grade-4")); });
  }
}

describe("a list round with a way back", () => {
  it("ends on that one button, and it goes back", async () => {
    const words = ["город", "хотеть"];
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words, title: "Before the video", after: "Continue to video" } }} />);
    await playThrough(words.length);
    const back = await screen.findByTestId("round-after");
    expect(screen.getByText("Continue to video")).toBeTruthy();
    // Not the day's options: those belong to the Study tab, not to the video.
    expect(screen.queryByTestId("trouble-round")).toBeNull();
    expect(screen.queryByTestId("study-ahead")).toBeNull();
    expect(screen.queryByTestId("known-round")).toBeNull();
    expect(screen.queryByTestId("continue")).toBeNull();
    await act(async () => { fireEvent.press(back); });
    expect(nav.goBack).toHaveBeenCalled();
  });

  /* A round with somewhere to go on to (the summary's, 2026-10-09) ends on
     Continue, which goes there rather than back. */
  it("goes on to `next` with a Continue, not back", async () => {
    nav.replace = jest.fn();
    const words = ["город", "хотеть"];
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words, title: "Lesson", next: ["Video", { videoId: "x" }] } }} />);
    await playThrough(words.length);
    const on = await screen.findByTestId("round-after");
    expect(screen.getByText("Continue")).toBeTruthy();
    await act(async () => { fireEvent.press(on); });
    expect(nav.replace).toHaveBeenCalledWith("Video", { videoId: "x" });
  });

  /* A card already held (80+) is left out of a list handed in (the owner,
     2026-10-05: "they probably don't need to view it before the video"). */
  const held = () => ({ recognise: { state: REVIEW, s: 400, d: 3, reps: 9, lapses: 0, steps: 0,
                                     lastAt: Date.now() - DAY, dueAt: Date.now() + 300 * DAY } });
  it("leaves out the cards already mastered", () => {
    const st = { ...base, flash: ["recognise"], seen: { "город": held() } };
    const s = sessionFor(st, { round: "list", words: ["город", "хотеть"], title: "Before the video" });
    expect(s.items.map((x) => x.word)).toEqual(["хотеть"]);
  });

  it("goes straight to the way on when every card is mastered", async () => {
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words: ["город"], title: "Before the video", after: "Continue to video" } }} />,
      { seen: { "город": held() } });
    expect(await screen.findByTestId("round-after")).toBeTruthy();
    expect(screen.queryByText("Show")).toBeNull();
  });

  /* A card answered today and scheduled out is not dealt again today (the
     owner, 2026-10-19: "I keep getting drilled with the same exact word even
     when I'm pressing easy"). Until then it was dealt and its grade thrown
     away as "practice" — which is what hid the repeat and froze the score. */
  const answeredToday = () => ({ recognise: { state: REVIEW, s: 2.3, d: 5, reps: 3, lapses: 0, steps: 0,
                                              // A second ago, not half an hour: for thirty minutes after the day rolls,
                                              // "half an hour ago" was yesterday and this failed on correct code.
                                              lastAt: Date.now() - 1000, dueAt: Date.now() + 2 * DAY } });
  it("leaves out a card answered today that is scheduled out", () => {
    const st = { ...base, flash: ["recognise"], seen: { "город": answeredToday() } };
    const s = sessionFor(st, { round: "list", words: ["город", "хотеть"], title: "Gaps" });
    expect(s.items.map((x) => x.word)).toEqual(["хотеть"]);
  });

  /* …while one answered Again today is in a learning step, due within
     minutes, and is dealt — and every grade it gets counts. */
  it("deals a card answered Again today, and grades it", async () => {
    const relearning = { recognise: { state: 3, s: 2.3, d: 5, reps: 3, lapses: 1, steps: 1,
                                      lastAt: Date.now() - 60000, dueAt: Date.now() + 5 * 60000 } };
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words: ["город"], title: "Gaps" } }} />, { seen: { "город": relearning } });
    await act(async () => { fireEvent.press(await screen.findByText("Show")); });
    await act(async () => { fireEvent.press(screen.getByTestId("grade-4")); });
    await flushState();
    const card = (await global.__db.saved("p1")).seen["город"].recognise;
    expect(card.s).not.toBe(2.3);
    expect(card.dueAt).toBeGreaterThan(Date.now() + DAY);   // Easy took it out of the step
  });

  /* The card on screen is what a tester's report is about (about.js). */
  it("registers the card on screen for a report", async () => {
    const { currentAbout } = require("../src/about");
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words: ["город"], title: "Gaps" } }} />);
    await screen.findByText("Show");
    expect(currentAbout()).toMatchObject({ kind: "word card", word: "город", step: "1 of 1" });
  });

  /* The back of a word card carries the grammar line under the word, and the
     front does not — the class and gender would be a hint before the turn. */
  it("says what the word is on the back, not the front", async () => {
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words: ["город"], title: "Gaps" } }} />);
    await screen.findByText("Show");
    expect(screen.queryByTestId("grammar-line")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText("Show")); });
    expect(await screen.findByTestId("grammar-line")).toBeTruthy();
  });

  /* "If I skip a bunch of questions on the flashcards and then I change my
     mind later and want to do some flashcards, it will just say round
     finished and not allow me to continue studying" (the owner, 2026-12-07):
     smart study's "Review" round, skipped to its end, sits at the root of the
     Cards stack, where going back does nothing. */
  it("a round skipped to its end goes on into the review, never a dead end", async () => {
    const root = { ...nav, canGoBack: () => false, addListener: jest.fn(() => () => {}) };
    await withProfile(<Study navigation={root}
      route={{ key: "cards-1", params: { round: "list", words: ["город", "хотеть"], title: "Review", after: "Continue" } }} />);
    await act(async () => { fireEvent.press(await screen.findByText("Skip ▶")); });
    await act(async () => { fireEvent.press(await screen.findByText("Skip ▶")); });
    const on = await screen.findByTestId("round-after");
    await act(async () => { fireEvent.press(on); });
    expect(root.goBack).not.toHaveBeenCalled();
    // The day's review is dealt in its place: a card, not "Round finished."
    expect(screen.queryByText("Round finished.")).toBeNull();
    expect(await screen.findByText("Show")).toBeTruthy();
  });

  it("coming back to the tab after a finished round opens the options", async () => {
    const handlers = {};
    const tab = { ...nav, canGoBack: () => false,
                  addListener: jest.fn((ev, fn) => { handlers[ev] = fn; return () => {}; }),
                  getState: () => ({ index: 0, routes: [{ key: "cards-2" }] }) };
    await withProfile(<Study navigation={tab}
      route={{ key: "cards-2", params: { round: "list", words: ["город"], title: "Review", after: "Continue" } }} />);
    await act(async () => { fireEvent.press(await screen.findByText("Skip ▶")); });
    expect(await screen.findByText("Round finished.")).toBeTruthy();
    await act(async () => { handlers.blur(); handlers.focus(); });
    expect(screen.queryByText("Round finished.")).toBeNull();
    expect(await screen.findByTestId("study-start")).toBeTruthy();
  });

  it("without one, ends on the day's options as before", async () => {
    await withProfile(<Study navigation={nav}
      route={{ params: { round: "list", words: ["город"], title: "Gaps" } }} />);
    await playThrough(1);
    expect(await screen.findByTestId("study-state")).toBeTruthy();
    expect(screen.queryByTestId("round-after")).toBeNull();
  });
});
