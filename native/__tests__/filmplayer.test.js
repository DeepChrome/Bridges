/* A film's stops in the player (the owner, 2026-11-28): each is marked on its
 * line of the transcript, so it is seen coming and can be gone back to; some
 * speak up before their line; every one has a check — a question, a gap, a
 * word to write — and the grammar point only after it. */
import React from "react";
import { render, screen, fireEvent, act, within, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { FILMS, partsOf, momentEnd, preDue, gapped, optionsOf, rightWord, markLabel } from "../src/films";
import { Video } from "../src/screens/Video";
import { setLibraryState } from "../src/immerse";
import { SCHEMA_VERSION } from "@core/state";

jest.setTimeout(30000);
jest.mock("../src/youtube", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { YouTube: React.forwardRef((props, ref) => {
    global.__yt = props;
    global.__ytCalls = global.__ytCalls || { pause: jest.fn(), seek: jest.fn(), toggle: jest.fn() };
    React.useImperativeHandle(ref, () => ({ ...global.__ytCalls, watch: jest.fn(), captions: jest.fn(), skip: jest.fn() }));
    return React.createElement(View, { testID: "yt-player" });
  }) };
});

const nav = { navigate: jest.fn(), goBack: jest.fn(), setParams: jest.fn(), setOptions: jest.fn(), pop: jest.fn(),
              dispatch: jest.fn() };
const base = { v: SCHEMA_VERSION, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, mined: {} };
async function open(videoId) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "monkeynaut", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify(base));
  return await render(<SessionProvider><Video navigation={nav} route={{ params: { videoId } }} /></SessionProvider>);
}
const tick = async (ms) => { await act(async () => { global.__yt.onTime(ms, 0); }); };

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear(); jest.clearAllMocks();
  global.__ytCalls = { pause: jest.fn(), seek: jest.fn(), toggle: jest.fn() };
  setLibraryState({ stops: true });
});
afterEach(async () => { await flushState(); });

const parts = partsOf(FILMS.brat);
const all = parts.flatMap((p) => p.moments.map((m, k) => ({ p, m, k })));
const firstOf = (fn) => all.find(({ m }) => fn(m));

describe("the film's moments as data", () => {
  it("every moment has a check, of three kinds, and some speak up first", () => {
    expect(all.length).toBeGreaterThanOrEqual(30);
    for (const { m } of all) {
      expect(["choice", "gap", "type"]).toContain(m.check && m.check.kind);
      if (m.check.kind === "choice") {
        expect(m.check.ask).toBeTruthy();
        expect(new Set(m.check.options).size).toBe(4);
      } else {
        // The word is in the line, once, so the gap is a gap.
        expect(gapped(m)).not.toBe(m.ru);
        expect(gapped(m).split("___").length).toBe(2);
        expect(rightWord(m.check, m.check.word.toUpperCase())).toBe(true);
        expect(rightWord(m.check, "")).toBe(false);
      }
      if (m.check.kind === "gap") expect(optionsOf(m.check).filter((o) => o.right).map((o) => o.label)).toEqual([m.check.word]);
    }
    const kinds = new Set(all.map(({ m }) => m.check.kind));
    expect(kinds.size).toBe(3);
    const pre = all.filter(({ m }) => m.pre).length;
    expect(pre).toBeGreaterThanOrEqual(8);
    expect(pre).toBeLessThan(all.length);
  });

  it("the heads-up fires going into the line, once, and not on a seek past it", () => {
    const { p, k } = firstOf((m) => m.pre);
    const m = p.moments[k];
    expect(preDue(p.moments, m.t - 5000, new Set())).toBe(-1);
    expect(preDue(p.moments, m.t + 100, new Set())).toBe(k);
    expect(preDue(p.moments, m.t + 100, new Set([k]))).toBe(-1);
    expect(preDue(p.moments, m.t + 9000, new Set())).not.toBe(k);
  });
});

describe("the film's moments in the player", () => {
  it("marks each on its line of the transcript; a press opens it", async () => {
    const p = parts[0];
    await open(p.id);
    for (let k = 0; k < p.moments.length; k++) {
      expect((await screen.findByTestId(`transcript-mark-${k}`)).props.accessibilityLabel).toBe(`${markLabel(p.moments[k])}: open`);
    }
    await act(async () => { fireEvent.press(screen.getByTestId("transcript-mark-1")); });
    expect(await screen.findByTestId("video-moment")).toBeTruthy();
    expect(global.__ytCalls.pause).toHaveBeenCalled();
  });

  it("speaks up before a line that has something to listen for, then checks after it", async () => {
    const { p, k } = firstOf((m) => m.pre && m.check.kind === "choice") || firstOf((m) => m.pre);
    const m = p.moments[k];
    await open(p.id);
    await tick(m.t + 100);
    const pre = await screen.findByTestId("video-moment-pre");
    expect(within(pre).getByTestId("video-moment-pre-text").props.children).toBe(m.pre);
    await act(async () => { fireEvent.press(screen.getByTestId("video-moment-listen")); });
    expect(screen.queryByTestId("video-moment-pre")).toBeNull();
    // Just after the line: its check, and not the heads-up again.
    await tick(momentEnd(m) + 200);
    expect(await screen.findByTestId("video-moment")).toBeTruthy();
    expect(screen.queryByTestId("video-moment-point")).toBeNull();
  });

  it("a question: the point comes only after an answer, and the mark goes quiet", async () => {
    const { p, k } = firstOf((m) => m.check.kind === "choice" && !m.pre) || firstOf((m) => m.check.kind === "choice");
    const m = p.moments[k];
    await open(p.id);
    await act(async () => { fireEvent.press(await screen.findByTestId(`transcript-mark-${k}`)); });
    const sheet = await screen.findByTestId("video-moment");
    expect(within(sheet).getByTestId("video-moment-ask").props.children).toBe(m.check.ask);
    // The line is not shown while its meaning is the question.
    expect(within(sheet).queryByTestId("video-moment-ru")).toBeNull();
    const opts = within(sheet).getAllByTestId(/^video-moment-opt-/);
    expect(opts.length).toBe(4);
    await act(async () => { fireEvent.press(opts[0]); });
    expect(await screen.findByTestId("video-moment-point")).toBeTruthy();
    expect(screen.getByTestId("video-moment-ru")).toBeTruthy();
  });

  it("a word to write: checked against the line's own word", async () => {
    const hit = firstOf((m) => m.check.kind === "type");
    const { p, k } = hit;
    const m = p.moments[k];
    await open(p.id);
    await act(async () => { fireEvent.press(await screen.findByTestId(`transcript-mark-${k}`)); });
    expect((await screen.findByTestId("video-moment-gap")).props.children).toBe(gapped(m));
    fireEvent.changeText(screen.getByTestId("video-moment-input"), m.check.word);
    await waitFor(() => expect(screen.getByTestId("video-moment-input").props.value).toBe(m.check.word));
    await act(async () => { fireEvent.press(screen.getByTestId("video-moment-check")); });
    expect(await screen.findByText("Correct")).toBeTruthy();
    expect(screen.getByTestId("video-moment-point")).toBeTruthy();
  });

  it("stops nowhere with Pause at key lines off", async () => {
    setLibraryState({ stops: false });
    const { p, k } = firstOf((m) => m.pre);
    await open(p.id);
    await tick(p.moments[k].t + 100);
    await tick(momentEnd(p.moments[k]) + 200);
    expect(screen.queryByTestId("video-moment-pre")).toBeNull();
    expect(screen.queryByTestId("video-moment")).toBeNull();
    // The marks are still there to open by hand.
    expect(screen.getByTestId(`transcript-mark-${k}`)).toBeTruthy();
  });
});
