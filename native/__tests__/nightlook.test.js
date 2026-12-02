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
  global.fetch = jest.fn(async (url) => {
    const src = NEWS_SOURCES.find((s) => s.url === url);
    return src && src.id === "bbc" ? { ok: true, text: async () => RSS("Новость дня", "https://bbc.example/a") }
      : { ok: false, text: async () => "" };
  });
  await render(<News navigation={nav} />);
  await waitFor(() => expect(screen.getByTestId("news-bbc")).toBeTruthy());
  // The headline is plain type: not one link a word, and no summary or Read link under it.
  expect(screen.getByText("Новость дня")).toBeTruthy();
  expect(screen.queryByText("Read")).toBeNull();
  expect(screen.queryByText(/Первое предложение/)).toBeNull();
  expect(screen.getByTestId("news-kind-independent")).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("news-en-bbc")).toBeTruthy());
  await act(async () => { fireEvent.press(screen.getByTestId("news-bbc")); });
  expect(nav.navigate).toHaveBeenCalledWith("Article", expect.objectContaining({ item: expect.objectContaining({ link: "https://bbc.example/a" }) }));
});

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
