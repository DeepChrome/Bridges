/* The Night theme's home (screens/Today.js; the owner picked "Today first" off
 * the design canvas, 2026-12-01): the next lesson as the one loud card, the
 * day's two figures, the course as a list — and the path as a Map one press
 * away. It reads what the path reads, so the two cannot disagree. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Learn, { Home } from "../src/screens/Learn";
import { setTheme, resetAppearance } from "../src/appearance";
import { STAGES } from "../src/data";

const nav = { navigate: jest.fn(), goBack: jest.fn() };
const core1 = STAGES[0].core;

async function open(state = {}, props = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({
    v: 10, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
    speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], ...state }));
  const Screen = props.map ? Learn : Home;
  const { map, ...rest } = props;
  await render(<SessionProvider><Screen navigation={nav} {...rest} /></SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); nav.navigate.mockClear(); });
afterEach(async () => { resetAppearance(); await flushState(); });

it("opens on the day's four tiles, with Continue and Smart study side by side, and no path", async () => {
  await act(async () => { setTheme("night"); });
  await open({ streak: 4 });
  expect(await screen.findByTestId("today-home")).toBeTruthy();
  // The path's discs are not under it, and no list of chapters either.
  expect(screen.queryByTestId(`face-${core1.id}`)).toBeNull();
  expect(screen.queryByTestId("today-chapter-1")).toBeNull();
  expect(screen.getByTestId("today-chapter")).toHaveTextContent(/Chapter 1/);
  // Four tiles: a lesson, a review, a drill, something to listen to.
  for (const id of ["today-next", "today-cards", "today-grammar", "today-listen"]) expect(screen.getByTestId(id)).toBeTruthy();
  // The lesson's steps are a ring with a count, not a row of bars that reads as a pager.
  expect(screen.getByTestId("today-steps")).toBeTruthy();
  expect(screen.queryByTestId("today-step-todo")).toBeNull();
  // The old drive tile is gone.
  expect(screen.queryByTestId("today-drive")).toBeNull();
  // Continue and Smart study share one row.
  const row = screen.getByTestId("today-actions");
  expect(row).toContainElement(screen.getByTestId("next-step"));
  expect(row).toContainElement(screen.getByTestId("smart-start"));
  // A fresh learner: the first lesson of the first unit.
  await act(async () => { fireEvent.press(screen.getByTestId("next-step")); });
  // A lesson opens on the Learn tab, with the path under it.
  expect(nav.navigate).toHaveBeenCalledWith("Learn", expect.objectContaining({ screen: "Vocab", initial: false,
    params: expect.objectContaining({ unitId: core1.id, index: 0 }) }));
  nav.navigate.mockClear();
  await act(async () => { fireEvent.press(screen.getByTestId("today-next")); });
  // A lesson opens on the Learn tab, with the path under it.
  expect(nav.navigate).toHaveBeenCalledWith("Learn", expect.objectContaining({ screen: "Vocab", initial: false,
    params: expect.objectContaining({ unitId: core1.id, index: 0 }) }));
  await act(async () => { fireEvent.press(screen.getByTestId("today-cards")); });
  expect(nav.navigate).toHaveBeenCalledWith("Study");
  // Chapter 1 has no grammar point: the drill tile is the mixed drill.
  await act(async () => { fireEvent.press(screen.getByTestId("today-grammar")); });
  expect(nav.navigate).toHaveBeenCalledWith("Practice", expect.objectContaining({ screen: "Drill", params: { type: "mixed" } }));
  await act(async () => { fireEvent.press(screen.getByTestId("today-map")); });
  expect(nav.navigate).toHaveBeenCalledWith("Learn", { screen: "Path" });
  await act(async () => { fireEvent.press(screen.getByTestId("today-streak")); });
  expect(nav.navigate).toHaveBeenCalledWith("Stats");
});

it("the listening tile opens the episode its lesson works towards", async () => {
  await act(async () => { setTheme("night"); });
  await open();
  await screen.findByTestId("today-home");
  // The episode is worked out just after the first draw.
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  await act(async () => { fireEvent.press(screen.getByTestId("today-listen")); });
  expect(nav.navigate).toHaveBeenCalledWith("Practice", expect.objectContaining({ screen: "Drive",
    params: expect.objectContaining({ hub: expect.any(String) }) }));
});

it("a tile whose work is done today wears a tick", async () => {
  await act(async () => { setTheme("night"); });
  const { today } = require("@core/util");
  await open({ drills: { mixed: { best: 90, runs: 1, day: today() } } });
  expect(await screen.findByTestId("today-grammar-done")).toBeTruthy();
  expect(screen.queryByTestId("today-listen-done")).toBeNull();
  // …and fades back, its words faint, the tick at full strength (2026-12-03).
  const opacity = (id) => [].concat(screen.getByTestId(id).props.style).reduce((a, s) => ({ ...a, ...(s || {}) }), {}).opacity;
  const { DONE_FADE } = require("../src/screens/Today");
  expect(opacity("today-grammar-body")).toBe(DONE_FADE);
  expect(opacity("today-listen-body")).toBe(1);
});

it("the Map is the path itself, under the same theme", async () => {
  await act(async () => { setTheme("night"); });
  await open({}, { map: true, route: { params: { map: true } } });
  expect(await screen.findByTestId(`face-${core1.id}`)).toBeTruthy();
  expect(screen.queryByTestId("today-home")).toBeNull();
});

it("Home is the day in every theme, and Learn the path", async () => {
  await act(async () => { setTheme("classic"); });
  await open();
  expect(await screen.findByTestId("today-home")).toBeTruthy();
  expect(screen.queryByTestId(`face-${core1.id}`)).toBeNull();
});
