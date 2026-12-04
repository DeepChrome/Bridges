/* Questions on a list of words handed in (flows/Quiz.js RecapFlow): the words
 * of a drive just finished. The day's recap this also was went on 2026-12-04
 * (the owner: "remove today's recap"), so the path offers nothing and the
 * flow asks about the list and nothing else. The question mix itself is
 * core.test.mjs's.
 */

import React from "react";
import { render, screen } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { UN } from "../src/data";
import Learn from "../src/screens/Learn";
import { RecapFlow } from "../src/flows/Quiz";

const nav = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => jest.fn()),
              setOptions: jest.fn() };
const base = {
  v: 6, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
  speech: { attempts: [], tagCounts: {} }, streak: 1,
};

async function withProfile(state, el) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "teddy", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, ...state }));
  return await render(<SessionProvider>{el}</SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); jest.clearAllMocks(); });
afterEach(async () => { await flushState(); });

it("the path and the home offer no recap", async () => {
  await withProfile({}, <Learn navigation={nav} />);
  await screen.findByTestId("next-step");
  expect(screen.queryByTestId("recap-open")).toBeNull();
});

it("says so when handed nothing", async () => {
  await withProfile({}, <RecapFlow navigation={nav} route={{ params: {} }} />);
  expect(await screen.findByText("Nothing to ask yet")).toBeTruthy();
});

it("runs questions on the words handed in", async () => {
  const words = UN[0].w.slice(0, 8);
  await withProfile({}, <RecapFlow navigation={nav} route={{ params: { words, title: "A drive" } }} />);
  expect(await screen.findByTestId("question-block")).toBeTruthy();
});