/* Immerse → News (core/news.js, screens/News.js): the feeds are read live, so
   the test feeds the screen two outlets' XML and reads what it draws. */
import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import { News, resetNews } from "../src/screens/News";
import { Article } from "../src/screens/Article";
import { NewsVideo } from "../src/screens/NewsVideo";
import { SessionProvider } from "../src/session";
import { parseFeed, mergeNews, checkNews, plain, clip, ago, when, significant, topicOf, extractArticle, sentencesOf, NEWS_SOURCES } from "@core/news";

jest.mock("../src/lib/feedback", () => ({
  ...jest.requireActual("../src/lib/feedback"),
  config: () => ({ url: "https://w.example/v1/translate", base: "https://w.example", token: "t" }),
  translateLines: jest.fn(async (lines) => ({ ok: true, en: lines.map((l, k) => `EN ${k}: ${l.length}`) })),
}));
// A voice that is still speaking, so the line being read stays the line being read.
jest.mock("../src/audio", () => ({
  ...jest.requireActual("../src/audio"),
  speakLine: jest.fn(() => new Promise(() => {})),
}));
const nav = { navigate: jest.fn() };
const PAGE = `<html><head><title>x</title><script>var a = "<p>не текст, а код, которого здесь быть не должно вовсе</p>";</script></head><body>
  <nav><p>Меню сайта, которое не является текстом статьи вообще</p></nav>
  <article><h1>Заголовок статьи</h1>
  <p>Первое предложение статьи о событиях. Второе предложение идёт сразу за ним!</p>
  <p>Нажмите, чтобы скопировать ссылку в буфер обмена вашего устройства</p>
  <p>Третье предложение начинает новый абзац текста. В. Путин сказал об этом вчера.</p></article></body></html>`;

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

it("draws both kinds, says which is which, filters, and opens a row in the app", async () => {
  global.fetch = jest.fn(async (url) => {
    const src = NEWS_SOURCES.find((s) => s.url === url);
    const body = src.id === "bbc" ? RSS("Новость дня", "https://bbc.example/a", "Tue, 01 Dec 2026 09:00:00 GMT")
      : src.id === "tass" ? RSS("Заявление", "https://tass.example/b", "Tue, 01 Dec 2026 08:00:00 GMT")
      : src.id === "kremlin-video" ? ATOM : null;
    return body ? { ok: true, text: async () => body } : { ok: false, text: async () => "" };
  });
  await render(<News navigation={nav} />);
  await waitFor(() => expect(screen.getByTestId("news-bbc")).toBeTruthy());
  expect(screen.getByTestId("news-tass")).toBeTruthy();
  expect(screen.getByTestId("news-kremlin-video")).toBeTruthy();
  expect(screen.getAllByTestId("news-kind-state").length).toBe(2);
  expect(screen.getAllByTestId("news-kind-independent").length).toBe(1);
  // Each headline has its English under it, asked for once.
  await waitFor(() => expect(screen.getByTestId("news-en-bbc")).toBeTruthy());
  expect(require("../src/lib/feedback").translateLines).toHaveBeenCalledTimes(1);
  // An article opens in the reader, a video in the player.
  await act(async () => { fireEvent.press(screen.getByTestId("news-open-bbc")); });
  expect(nav.navigate).toHaveBeenCalledWith("Article", expect.objectContaining({ item: expect.objectContaining({ link: "https://bbc.example/a?a=1&b=2" }) }));
  await act(async () => { fireEvent.press(screen.getByTestId("news-open-kremlin-video")); });
  expect(nav.navigate).toHaveBeenCalledWith("NewsVideo", expect.objectContaining({ item: expect.objectContaining({ videoId: "abc123XYZ_-" }) }));
  // Whose: independent only. What: videos only, which leaves the Kremlin's out too.
  await act(async () => { fireEvent.press(screen.getByTestId("news-kind")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-filter-independent")); });
  expect(screen.queryByTestId("news-tass")).toBeNull();
  expect(screen.getByTestId("news-bbc")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("news-kind")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-filter-all")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-type")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-type-video")); });
  expect(screen.queryByTestId("news-bbc")).toBeNull();
  expect(screen.getByTestId("news-kremlin-video")).toBeTruthy();
});

it("keeps significant news and says what a piece is about, in English", () => {
  expect(topicOf("Политика")).toBe("Politics");
  expect(topicOf("В мире")).toBe("World");
  expect(topicOf("Нечто иное")).toBe("");
  expect(significant({ title: "Диетолог рассказал, сколько мандаринов можно съесть", topic: "" })).toBe(false);
  expect(significant({ title: "Матч завершился вничью", topic: "Sport" })).toBe(false);
  expect(significant({ title: "Путин провёл переговоры в Кремле", topic: "" })).toBe(true);
  expect(significant({ title: "В городе открыли новый мост", topic: "Society" })).toBe(true);
  // Filler never reaches the list; a video channel's own feed is not filtered.
  const merged = mergeNews({ ria: [{ title: "Врач назвал полезный продукт", link: "https://r/1", at: 5 },
                                   { title: "Правительство утвердило бюджет", link: "https://r/2", at: 4 }] });
  expect(merged.map((x) => x.link)).toEqual(["https://r/2"]);
  expect(when(Date.now() - 2 * 3600000)).toBe("2 h ago");
  expect(when(Date.parse("2026-11-20T10:00:00Z"), Date.parse("2026-12-01T10:00:00Z"))).toBe("20 Nov");
});

it("lifts an article's prose out of its page, a sentence at a time", () => {
  const a = extractArticle(PAGE);
  expect(a.title).toBe("Заголовок статьи");
  // The script, the menu and the page's own furniture are not the article.
  expect(a.paragraphs.length).toBe(2);
  expect(a.paragraphs[0]).toMatch(/^Первое предложение/);
  const s = a.paragraphs.flatMap(sentencesOf);
  expect(s).toEqual(["Первое предложение статьи о событиях.", "Второе предложение идёт сразу за ним!",
    "Третье предложение начинает новый абзац текста.", "В. Путин сказал об этом вчера."]);
  // Prose set in classed blocks (RIA) is read when there are no paragraphs.
  const ria = extractArticle(`<div class="article__text">Первый блок текста статьи, достаточно длинный для абзаца.</div><div class="article__text">Второй блок текста статьи, тоже достаточно длинный.</div>`);
  expect(ria.paragraphs.length).toBe(2);
});

it("reads an article in the app: its lines, English under them, and the line being read", async () => {
  const { translateLines } = require("../src/lib/feedback");
  translateLines.mockClear();
  global.fetch = jest.fn(async () => ({ ok: true, text: async () => PAGE }));
  const item = { title: "Заголовок статьи", link: "https://bbc.example/a", name: "BBC", kind: "independent", summary: "Кратко." };
  await render(<Article route={{ params: { item } }} navigation={nav} />);
  await waitFor(() => expect(screen.getByTestId("article-line-3")).toBeTruthy());
  expect(screen.queryByTestId("article-line-4")).toBeNull();
  expect(screen.queryByTestId("article-en-0")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("article-en")); });
  await waitFor(() => expect(screen.getByTestId("article-en-0")).toBeTruthy());
  expect(translateLines).toHaveBeenCalledTimes(1);
  expect(translateLines.mock.calls[0][0].length).toBe(4);
  expect(screen.getByTestId("article-en-note")).toHaveTextContent("Machine translation");
  // Listen: the first line is the one being read, tinted.
  await act(async () => { fireEvent.press(screen.getByTestId("article-listen")); });
  const flat = (node) => [].concat(node.props.style || []).reduce((a, s) => ({ ...a, ...(s || {}) }), {});
  await waitFor(() => expect(flat(screen.getByTestId("article-line-0")).backgroundColor).not.toBe("transparent"));
  await act(async () => { fireEvent.press(screen.getByTestId("article-listen")); });
});

it("a page that gives up no text shows the summary and says where the rest is", async () => {
  global.fetch = jest.fn(async () => ({ ok: true, text: async () => "<html><body><div id=app></div></body></html>" }));
  const item = { title: "Заголовок", link: "https://tass.example/a", name: "ТАСС", kind: "state", summary: "Краткое изложение новости." };
  await render(<Article route={{ params: { item } }} navigation={nav} />);
  await waitFor(() => expect(screen.getByTestId("article-unread")).toBeTruthy());
  expect(screen.getByTestId("article-line-0")).toBeTruthy();
});

it("says so when nothing could be fetched", async () => {
  global.fetch = jest.fn(async () => { throw new Error("offline"); });
  await render(<News />);
  await waitFor(() => expect(screen.getByTestId("news-empty")).toBeTruthy());
});

it("a news video with a transcript made for it shows it under the picture, English and all", async () => {
  const lines = [[0, "Добрый вечер", [0, 40]], [2000, "сегодня в Москве", [0, 30, 60]]];
  global.fetch = jest.fn(async (url) => (String(url).endsWith("/news/vid00000001.json")
    ? { ok: true, json: async () => ({ id: "vid00000001", lines, en: ["Good evening", "today in Moscow"] }) }
    : { ok: false, json: async () => null }));
  const item = { videoId: "vid00000001", title: "Новости дня", en: "News of the day", name: "DW", kind: "independent", link: "https://y/1" };
  await render(<SessionProvider><NewsVideo route={{ params: { item } }} /></SessionProvider>);
  await waitFor(() => expect(screen.getByTestId("news-transcript")).toBeTruthy());
  expect(screen.getByText("Good evening")).toBeTruthy();
  // With our transcript there, the picture's own caption switch is not offered.
  expect(screen.queryByTestId("news-cc")).toBeNull();
});

it("a news video with none yet offers YouTube's captions, Russian or English", async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null }));
  const item = { videoId: "vid00000002", title: "Новости дня", name: "Кремль", kind: "state", link: "https://y/2" };
  await render(<SessionProvider><NewsVideo route={{ params: { item } }} /></SessionProvider>);
  await waitFor(() => expect(screen.getByTestId("news-cc")).toBeTruthy());
  expect(screen.queryByTestId("news-transcript")).toBeNull();
  expect(screen.queryByText("YouTube")).toBeNull();
});
