/* A film watched in parts (src/films.js; the owner, 2026-11-28: "create a
 * module that uses the video series Brat… watch those parts, answer
 * questions, pause at parts if needed that illustrate a point"). */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { FILMS, filmOf, partsOf, momentDue, momentEnd, isFilmPart } from "../src/films";
import { videos } from "../src/data";
import { Immerse } from "../src/screens/Immerse";
import { VideoSummary } from "../src/screens/VideoSummary";
import { setLibraryState } from "../src/immerse";
import { SCHEMA_VERSION } from "@core/state";

const nav = { navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), dispatch: jest.fn(),
              addListener: jest.fn(() => () => {}) };
const base = { v: SCHEMA_VERSION, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, mined: {},
               notices: { immerse: 1 } };

async function withProfile(ui, state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "monkeynaut", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, ...state }));
  return await render(<SessionProvider>{ui}</SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); jest.clearAllMocks(); });
afterEach(async () => { await flushState(); });

describe("the pause at a line", () => {
  const moments = [{ t: 10000, ru: "Как тебя зовут?" }, { t: 60000, ru: "Я не знаю." }];
  it("comes just after the line has been said, once", () => {
    const end = momentEnd(moments[0]);
    expect(end).toBeGreaterThan(moments[0].t + 1500);
    expect(momentDue(moments, moments[0].t, new Set())).toBe(-1);        // not before it is said
    expect(momentDue(moments, end + 200, new Set())).toBe(0);
    expect(momentDue(moments, end + 200, new Set([0]))).toBe(-1);        // shown: not again
  });
  it("is not fired by a seek far past it", () => {
    expect(momentDue(moments, momentEnd(moments[0]) + 20000, new Set())).toBe(-1);
  });
});

describe("Брат, in parts", () => {
  const film = FILMS.brat;

  it("ships eight parts, each a library video with lines to catch and no questions after it", () => {
    expect(film).toBeTruthy();
    const parts = partsOf(film);
    expect(parts.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const p of parts) {
      expect(p.video.quiz).toBeUndefined();          // the end questions went on 2026-12-04
      expect(p.moments.length).toBeGreaterThanOrEqual(3);
      for (const m of p.moments) {
        expect(/[а-яё]/i.test(m.ru)).toBe(true);
        expect(m.en && m.point).toBeTruthy();
        expect(m.t).toBeLessThan(p.video.dur * 1000);
      }
      expect(filmOf(p.id).part.n).toBe(p.n);
    }
  });

  it("is its own tab: the next part leads, and its parts are not in the library list", async () => {
    setLibraryState({ tab: "films" });
    const parts = partsOf(film);
    await withProfile(<Immerse navigation={nav} />, { watched: { [parts[0].id]: 20000 } });
    expect(await screen.findByTestId("film-brat")).toBeTruthy();
    for (const p of parts) expect(screen.getByTestId(`film-part-${p.n}`)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByTestId("film-brat-continue")); });
    expect(nav.navigate).toHaveBeenCalledWith("VideoSummary", { videoId: parts[1].id });
    expect(videos().filter(isFilmPart).length).toBe(8);
    setLibraryState({ tab: "videos" });
  });

  it("a part's summary says what to listen for and plays each line from its moment", async () => {
    const p = partsOf(film)[2];
    await withProfile(<VideoSummary route={{ params: { videoId: p.id } }} navigation={nav} />);
    expect(await screen.findByTestId("film-before")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByTestId("film-moment-play-0")); });
    expect(nav.navigate).toHaveBeenCalledWith("Video", { videoId: p.id, at: p.moments[0].t, viaSummary: true });
  });
});
