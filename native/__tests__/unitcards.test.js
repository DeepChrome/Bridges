/* Night's unit screen (drawn in Paper, 2026-12-02): a lesson is a card named
 * by what it teaches, the next one the one tinted card, done ones ticked. The
 * other themes keep the list. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { UnitScreen } from "../src/screens/Unit";
import { setTheme, resetAppearance } from "../src/appearance";
import { STAGES, lessonCount } from "../src/data";

const nav = { navigate: jest.fn(), goBack: jest.fn() };
const core1 = STAGES[0].core;

async function open(state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({
    v: 10, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
    speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], ...state }));
  await render(<SessionProvider><UnitScreen navigation={nav} route={{ params: { unitId: core1.id } }} /></SessionProvider>);
}

/* The first lesson finished, as the state records it (path.test.js). */
const firstDone = () => ({ unit: { [core1.id]: { video: true, lessons: { 0: { v: true, q: 100, tries: 1 } } } } });

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); nav.navigate.mockClear(); });
afterEach(async () => { resetAppearance(); await flushState(); });

it("Night: a card a lesson, the next one marked, a press opens it", async () => {
  await act(async () => { setTheme("night"); });
  await open();
  const n = lessonCount(core1);
  for (let i = 0; i < n; i++) expect(await screen.findByTestId(`lesson-card-${i}`)).toBeTruthy();
  expect(screen.getAllByTestId("lesson-disc-next").length).toBe(1);
  expect(screen.queryByTestId("lesson-disc-done")).toBeNull();
  expect(screen.getByTestId("unit-count")).toHaveTextContent(`0 of ${n}`);
  await act(async () => { fireEvent.press(screen.getByTestId("lesson-card-1")); });
  expect(nav.navigate).toHaveBeenCalledWith("Lesson", { unitId: core1.id, index: 1 });
});

it("Night: a finished lesson is ticked and the next moves on", async () => {
  await act(async () => { setTheme("night"); });
  await open(firstDone());
  const done = await screen.findAllByTestId("lesson-disc-done");
  expect(done.length).toBe(1);
  expect(screen.getByTestId("unit-count")).toHaveTextContent(/^1 of /);
});

it("another theme keeps the list", async () => {
  await act(async () => { setTheme("classic"); });
  await open();
  expect(await screen.findByText(/Lesson 1/)).toBeTruthy();
  expect(screen.queryByTestId("lesson-card-0")).toBeNull();
});
