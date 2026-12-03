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
  // Articles first (2026-12-03): a video is one choice away.
  expect(screen.queryByTestId("news-kremlin-video")).toBeNull();
  // Each headline has its English under it, asked for once.
  await waitFor(() => expect(screen.getByTestId("news-en-bbc")).toBeTruthy());
  expect(require("../src/lib/feedback").translateLines).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.press(screen.getByTestId("news-type")); });
  await act(async () => { fireEvent.press(screen.getByTestId("news-type-all")); });
  expect(screen.getByTestId("news-kremlin-video")).toBeTruthy();
  expect(screen.getAllByTestId("news-kind-state").length).toBe(2);
  expect(screen.getAllByTestId("news-kind-independent").length).toBe(1);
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

/* Top stories (the owner, 2026-12-03: "embed entire articles in the app…
   the 3-5 biggest stories of the day from varied outlets"). */
it("picks the stories several outlets carry, one an outlet, never one TASS cannot give up", () => {
  const { topStories, storyKeys } = require("@core/news");
  const now = Date.parse("2026-12-03T12:00:00Z");
  const at = now - 3600000;
  const it_ = (source, name, kind, title, link) => ({ source, name, kind, title, link, at });
  const items = [
    it_("bbc", "BBC", "independent", "Путин и Пашинян договорились в Кремле о поставках", "b1"),
    it_("dw", "DW", "independent", "Армения между ЕС и РФ: о чем договорились Путин и Пашинян", "d1"),
    it_("tass", "ТАСС", "state", "Путин и Пашинян провели переговоры в Кремле", "t1"),
    it_("ria", "РИА Новости", "state", "Пашинян прибыл в Кремль на переговоры с Путиным", "r1"),
    it_("meduza", "Meduza", "independent", "В Москве открылась выставка кошек", "m1"),
    it_("bbc", "BBC", "independent", "Удар по Киеву: погибли пять человек", "b2"),
    it_("svoboda", "Радио Свобода", "independent", "Удар по Киеву повредил торговый центр", "s1"),
  ];
  expect(storyKeys("Пашинян прибыл в Кремль").has("пашин")).toBe(true);
  const top = topStories(items, 5, now);
  // The Kremlin story leads: three other outlets carry it.
  expect(["b1", "d1", "r1"]).toContain(top[0].link);
  expect(top[0].also.length).toBeGreaterThanOrEqual(2);
  // One story once, however many carried it; TASS never (its pages give up no text).
  const kremlin = top.filter((x) => ["b1", "d1", "r1"].includes(x.link));
  expect(kremlin.length).toBe(1);
  expect(top.some((x) => x.source === "tass")).toBe(false);
  // The strike on Kyiv is the second story, and the cats come last.
  expect(top.findIndex((x) => x.link === "b2" || x.link === "s1")).toBe(1);
  expect(top[top.length - 1].link).toBe("m1");
});

it("shows the top stories whole, each opening read in the app, and not again below", async () => {
  const { articleCache } = require("../src/screens/Article");
  articleCache.clear();
  const ARTICLE = `<html><body><article>${Array.from({ length: 5 }, (_, k) =>
    `<p>Это предложение номер ${k + 1} из статьи о переговорах в Кремле сегодня утром.</p>`).join("")}</article></body></html>`;
  global.fetch = jest.fn(async (url) => {
    const src = NEWS_SOURCES.find((s) => s.url === url);
    if (src && src.id === "bbc") return { ok: true, text: async () => RSS("Путин и Пашинян договорились в Кремле", "https://bbc.example/a", new Date().toUTCString()) };
    if (src && src.id === "dw") return { ok: true, text: async () => RSS("Пашинян и Путин встретились в Кремле", "https://dw.example/a", new Date().toUTCString()) };
    if (String(url).startsWith("https://bbc.example/a")) return { ok: true, text: async () => ARTICLE };
    return { ok: false, text: async () => "" };
  });
  await render(<News navigation={nav} />);
  await waitFor(() => expect(screen.getByTestId("news-top-0")).toBeTruthy());
  // DW's page gave up nothing, so the one top story is the BBC's, read whole.
  expect(screen.queryByTestId("news-top-1")).toBeNull();
  expect(screen.getByText(/min read/)).toBeTruthy();
  expect(screen.queryByTestId("news-bbc")).toBeNull();        // not listed twice
  expect(screen.getByTestId("news-dw")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("news-top-0")); });
  const [, params] = nav.navigate.mock.calls.find((c) => c[0] === "Article");
  // The reader opens on the whole article at once: nothing to fetch.
  global.fetch.mockClear();
  await render(<SessionProvider><Article route={{ params }} /></SessionProvider>);
  expect(screen.getByTestId("article-line-4")).toBeTruthy();
  expect(screen.queryByTestId("article-loading")).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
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
