/* Night's own drawings of shared things (the redesign, 2026-12-02). The suite
 * is pinned to Classic (jest.setup.js), so each Night branch is asserted here:
 * what is pressed still opens what it opened, and what was taken off the
 * screen is off it. */
import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { News, resetNews } from "../src/screens/News";
import { NEWS_SOURCES } from "@core/news";
import { setTheme, resetAppearance } from "../src/appearance";
import { Card, ToggleRow, SearchField, List } from "../src/ui";
import { palette } from "../src/theme";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { Runner } from "../src/screens/Run";

jest.mock("../src/lib/feedback", () => ({
  ...jest.requireActual("../src/lib/feedback"),
  config: () => ({ url: "https://w.example/v1/translate", base: "https://w.example", token: "t" }),
  translateLines: jest.fn(async (lines) => ({ ok: true, en: lines.map((l, k) => `EN ${k}`) })),
}));

const nav = { navigate: jest.fn() };
const RSS = (title, link) => `<rss><channel><item><title>${title}</title>
  <description>Первое предложение.</description><link>${link}</link>
  <pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item></channel></rss>`;

beforeEach(async () => { resetNews(); nav.navigate.mockClear(); await act(async () => { setTheme("night"); }); });
afterEach(() => { resetAppearance(); });

it("a news row is one control: a plain headline, its English, and a press that opens it", async () => {
  // Since 2026-12-03 the list is videos: articles are the top stories alone.
  const ATOM = `<feed><entry><yt:videoId>abc123XYZ_-</yt:videoId><title>Новость дня</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123XYZ_-"/><published>2026-12-01T10:00:00+00:00</published></entry></feed>`;
  global.fetch = jest.fn(async (url) => {
    const src = NEWS_SOURCES.find((s) => s.url === url);
    return src && src.id === "kremlin-video" ? { ok: true, text: async () => ATOM }
      : { ok: false, text: async () => "" };
  });
  await render(<News navigation={nav} />);
  await act(async () => { fireEvent.press(await screen.findByTestId("news-type")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-type-video")); });
  await waitFor(() => expect(screen.getByTestId("news-kremlin-video")).toBeTruthy());
  // The headline is plain type: not one link a word, and no Watch link under it.
  expect(screen.getByText("Новость дня")).toBeTruthy();
  expect(screen.queryByText("Watch")).toBeNull();
  expect(screen.getByTestId("news-kind-state")).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("news-en-kremlin-video")).toBeTruthy());
  await act(async () => { fireEvent.press(screen.getByTestId("news-kremlin-video")); });
  expect(nav.navigate).toHaveBeenCalledWith("NewsVideo", expect.objectContaining({ item: expect.objectContaining({ videoId: "abc123XYZ_-" }) }));
});

/* The English under a headline went missing on a phone: the list redraws while
   the request is out (the feeds land after the kept copy), the first answer
   was thrown away and the same headlines were asked for again. */
it("a list that changes while the English is on its way still shows it, asked for once", async () => {
  const { englishFor } = require("../src/screens/News");
  const { translateLines } = require("../src/lib/feedback");
  translateLines.mockClear();
  let answer;
  translateLines.mockImplementationOnce((lines) => new Promise((resolve) => {
    answer = () => resolve({ ok: true, en: lines.map((l) => `EN ${l}`) });
  }));
  const seen = [];
  const first = englishFor([{ title: "Первая" }, { title: "Вторая" }], (cache) => seen.push(new Map(cache)));
  await act(async () => {});
  // The redraw: one headline more, the same two still out.
  const second = englishFor([{ title: "Первая" }, { title: "Вторая" }, { title: "Третья" }], (cache) => seen.push(new Map(cache)));
  await act(async () => {});
  answer();
  const [a, b] = await Promise.all([first, second]);
  expect(a.get("Первая")).toBe("EN Первая");
  expect(b.get("Третья")).toBe("EN 0");                 // the mock's default answer, for the one new headline
  // Two requests in all: the two headlines once, the new one once.
  expect(translateLines).toHaveBeenCalledTimes(2);
  expect(translateLines.mock.calls[1][0]).toEqual(["Третья"]);
  // And the drawing was told as each answer landed.
  expect(seen.some((m) => m.get("Вторая") === "EN Вторая")).toBe(true);
});

/* The quiz (drawn in Paper): the question reads from the left and sits on its
   answers; an answer reads from the left and the right one gains a tick. A
   typed question keeps its stack from the top, keyboard and all (§30u). */
describe("a question in a run", () => {
  const flat = (s) => StyleSheet.flatten(s) || {};
  const choice = { kind: "choose-en", ask: "What does this mean?", prompt: "книга", cyr: true,
                   options: [{ label: "book", right: true }, { label: "table" }, { label: "chair" }, { label: "lamp" }] };
  const typed = { kind: "type", ask: "Type it", prompt: "book", cyr: false, typed: true, target: "книга", answer: "книга" };
  const withRunner = async (steps) => {
    await AsyncStorage.setItem("rb.accounts", JSON.stringify({
      list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
    return render(<SessionProvider><Runner steps={steps} onFinish={jest.fn()} gradeWords={false} /></SessionProvider>);
  };
  afterEach(async () => { await flushState(); await AsyncStorage.clear(); });

  it("reads from the left and sits on its answers", async () => {
    await withRunner([choice]);
    const block = flat((await screen.findByTestId("question-block")).props.style);
    expect(block.alignItems).toBe("flex-start");
    expect(block.justifyContent).toBe("flex-end");
    expect(block.flexGrow).toBe(1);
    expect(screen.queryByTestId("option-tick")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText("table")); });
    // The wrong pick is shown, and the right answer carries the tick.
    expect(screen.getByTestId("option-tick")).toBeTruthy();
  });

  it("leaves a typed question stacked from the top", async () => {
    await withRunner([typed]);
    const block = flat((await screen.findByTestId("question-block")).props.style);
    expect(block.flexGrow).toBe(0);
    expect(block.alignItems).toBe("center");
  });
});

/* The header: the same six controls in the same places (the owner's set), the
   five tools held in one capsule a step up from the page, the face beside it. */
it("a card draws no outline, whatever colour its caller asked for", async () => {
  await render(<Card testID="c" style={{ borderColor: "#ff0000", borderLeftColor: "#00ff00" }} />);
  const s = StyleSheet.flatten(screen.getByTestId("c").props.style);
  expect(s.borderColor).toBe("transparent");
  expect(s.borderLeftColor).toBe("#00ff00");          // an accent edge on one side stays
});

it("a switch wears the accent, and the search field is its fill", async () => {
  const t = palette();
  const on = jest.fn();
  await render(<List><ToggleRow testID="sw" title="Vibration" value onValueChange={on} /></List>);
  expect(screen.getByTestId("sw").props.trackColor || screen.getByTestId("sw").props.onTintColor).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText("Vibration")); });
  expect(on).toHaveBeenCalledWith(false);
  await render(<SearchField testID="q" value="" onChangeText={() => {}} placeholder="Search" label="Search" />);
  const box = StyleSheet.flatten(screen.getByPlaceholderText("Search").props.style);
  expect(box.borderColor).toBe(t.surface);
});

/* Last in the file: the sheet it opens leaves later renders here empty (§30by). */
/* Design C (2026-12-02), and then Report and Home back on the line (the owner,
   2026-12-03: "I hate that the home button and report button aren't there. We
   want to make sure feedback is quickly accessible"): back, title, Ask,
   Report, Home, More; More holds the screen's options, help and the profile.
   The face is on the home alone, which has no title. */
it("draws one header line: back, title, Ask, Report, Home, More; More holds the rest", async () => {
  const { HeaderTools, NightHeader, useHeaderOptions } = require("../src/headermenu");
  const { HeaderTitle } = require("../src/ui");
  const { chromeOf } = require("../src/theme");
  const { View } = require("react-native");
  const t = palette();
  const Stub = ({ id }) => <View testID={id} />;
  const onHome = jest.fn();
  const openOptions = jest.fn();
  const route = { name: "Practice", key: "k" };
  const Opts = () => { useHeaderOptions(route, openOptions, "Drill options"); return null; };
  const tools = () => (
    <HeaderTools route={route} navigation={{}} onHome={onHome}
                 AskButton={() => <Stub id="ask" />} HomeButton={() => <Stub id="home" />} />
  );
  const goBack = jest.fn();
  await render(
    <SessionProvider>
      <Opts />
      <NightHeader navigation={{ goBack }} route={route} back={{ title: "Learn" }}
                   options={{ headerRight: tools, headerTitle: () => <HeaderTitle title="Practice" /> }} />
    </SessionProvider>
  );
  for (const id of ["ask", "report-button", "home", "more-button"]) expect(screen.getByTestId(id)).toBeTruthy();
  for (const id of ["help-button", "options-button", "profile-button"]) expect(screen.queryByTestId(id)).toBeNull();
  expect(StyleSheet.flatten(screen.getByText("Practice").props.style).fontSize).toBe(20);
  fireEvent.press(screen.getByTestId("header-back"));
  expect(goBack).toHaveBeenCalled();
  // More: the screen's options first, then help; a report and Home are buttons now.
  await act(async () => { fireEvent.press(screen.getByTestId("more-button")); });
  expect(screen.getByText("Drill options")).toBeTruthy();
  expect(screen.queryByTestId("more-report")).toBeNull();
  expect(screen.queryByTestId("more-home")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("more-options")); });
  expect(openOptions).toHaveBeenCalled();
  expect(chromeOf(t).bg).toBe(t.bg);                    // no bar laid over the page
});
