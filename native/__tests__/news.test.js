/* Immerse → News (core/news.js, screens/News.js): the feeds are read live, so
   the test feeds the screen two outlets' XML and reads what it draws. */
import React from "react";
import { Linking } from "react-native";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import { News, resetNews } from "../src/screens/News";
import { parseFeed, mergeNews, checkNews, plain, clip, ago, NEWS_SOURCES } from "@core/news";

const RSS = (title, link, when) => `<rss><channel><title>Feed</title>
  <item><title><![CDATA[${title}]]></title><description><![CDATA[<p>Первое предложение. Второе &laquo;слово&raquo;.</p>]]></description>
  <link>${link}?a=1&amp;b=2</link><pubDate>${when}</pubDate></item>
  <item><title>Без ссылки</title></item></channel></rss>`;
const ATOM = `<feed><entry><yt:videoId>abc123XYZ_-</yt:videoId><title>Обращение</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abc123XYZ_-"/><published>2026-12-01T10:00:00+00:00</published></entry></feed>`;

beforeEach(() => { resetNews(); });

it("reads RSS and Atom, and keeps only what is an item", () => {
  expect(checkNews()).toEqual([]);
  const rss = parseFeed(RSS("Главная новость", "https://example.org/n", "Tue, 01 Dec 2026 09:00:00 GMT"));
  expect(rss.length).toBe(1);
  expect(rss[0]).toMatchObject({ title: "Главная новость", link: "https://example.org/n?a=1&b=2", videoId: null });
  expect(rss[0].summary).toBe("Первое предложение. Второе «слово».");
  expect(rss[0].at).toBe(Date.parse("2026-12-01T09:00:00Z"));
  const atom = parseFeed(ATOM);
  expect(atom[0]).toMatchObject({ title: "Обращение", videoId: "abc123XYZ_-", summary: "" });
  expect(plain("a &amp; b &#1071;")).toBe("a & b Я");
  expect(clip("Раз два три. Четыре пять шесть семь восемь.", 20)).toBe("Раз два три.");
  expect(ago(Date.now() - 3 * 3600000)).toBe("3 h");
  // Newest first, each row knowing whose it is; one outlet cannot be the whole list.
  const merged = mergeNews({ tass: Array.from({ length: 30 }, (_, k) => ({ title: `т${k}`, link: "https://t", at: k })), bbc: [{ title: "б", link: "https://b", at: 99 }] });
  expect(merged[0]).toMatchObject({ source: "bbc", kind: "independent" });
  expect(merged.filter((x) => x.source === "tass").length).toBe(8);
});

it("draws both kinds, says which is which, filters, and opens the outlet", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  global.fetch = jest.fn(async (url) => {
    const src = NEWS_SOURCES.find((s) => s.url === url);
    const body = src.id === "bbc" ? RSS("Новость дня", "https://bbc.example/a", "Tue, 01 Dec 2026 09:00:00 GMT")
      : src.id === "tass" ? RSS("Заявление", "https://tass.example/b", "Tue, 01 Dec 2026 08:00:00 GMT")
      : src.id === "kremlin-video" ? ATOM : null;
    return body ? { ok: true, text: async () => body } : { ok: false, text: async () => "" };
  });
  await render(<News />);
  await waitFor(() => expect(screen.getByTestId("news-bbc")).toBeTruthy());
  expect(screen.getByTestId("news-tass")).toBeTruthy();
  expect(screen.getByTestId("news-kremlin-video")).toBeTruthy();
  expect(screen.getAllByTestId("news-kind-state").length).toBe(2);
  expect(screen.getAllByTestId("news-kind-independent").length).toBe(1);
  await act(async () => { fireEvent.press(screen.getByTestId("news-filter-independent")); });
  expect(screen.queryByTestId("news-tass")).toBeNull();
  expect(screen.getByTestId("news-bbc")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("news-open-bbc")); });
  expect(open).toHaveBeenCalledWith("https://bbc.example/a?a=1&b=2");
});

it("says so when nothing could be fetched", async () => {
  global.fetch = jest.fn(async () => { throw new Error("offline"); });
  await render(<News />);
  await waitFor(() => expect(screen.getByTestId("news-empty")).toBeTruthy());
});
