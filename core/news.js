/* Recent news in Russian (the owner, 2026-12-01: "an option to source recent
 * news in Russian. Preferably from both state sources and independent
 * reputable sources. I wouldn't mind hearing Putin speak but… it would be nice
 * to get some international correspondence as well like BBC or Reuters or some
 * other reputable outlet outside of Russia's control").
 *
 * Nothing is harvested or stored: the app reads each outlet's own public feed
 * when the News tab is opened, shows its headlines with every word a link,
 * and hands the article or the video to the outlet's own page. So the list is
 * today's, and nothing here is the app's content.
 *
 * **`kind` is said on every row.** `state` is an outlet owned or run by the
 * Russian state; `independent` is one outside its control (a foreign public
 * broadcaster, or a Russian newsroom working from abroad). A learner hearing
 * the same event told twice is half the point, and it only works if each
 * telling says whose it is. Reuters has no Russian-language service; the BBC
 * and Deutsche Welle are the international ones that do.
 *
 * Pure: the sources, and the feed parser. No DOM, so a feed is read with
 * patterns; RSS (`item`) and Atom (`entry`, YouTube's) are the two shapes. */

export const NEWS_KINDS = [
  { id: "all", name: "All sources" },
  { id: "independent", name: "Independent" },
  { id: "state", name: "State" },
];

export const NEWS_SOURCES = [
  { id: "bbc", name: "BBC", kind: "independent", url: "https://feeds.bbci.co.uk/russian/rss.xml" },
  { id: "dw", name: "DW", kind: "independent", url: "https://rss.dw.com/rdf/rss-ru-all" },
  { id: "meduza", name: "Meduza", kind: "independent", url: "https://meduza.io/rss/all" },
  { id: "svoboda", name: "Радио Свобода", kind: "independent", url: "https://www.svoboda.org/api/z-pqpiev-qpp" },
  // `unread`: the outlet's page is built by script and gives up no text, so
  // its stories cannot be top stories, which are read whole (topStories).
  { id: "tass", name: "ТАСС", kind: "state", url: "https://tass.ru/rss/v2.xml", unread: true },
  { id: "ria", name: "РИА Новости", kind: "state", url: "https://ria.ru/export/rss2/index.xml" },
  // To listen to: each outlet's newest videos, from YouTube's own channel feed.
  { id: "bbc-video", name: "BBC", kind: "independent", video: true, url: "https://www.youtube.com/feeds/videos.xml?user=bbcrussian" },
  { id: "dw-video", name: "DW", kind: "independent", video: true, url: "https://www.youtube.com/feeds/videos.xml?user=deutschewellerussian" },
  { id: "ct-video", name: "Настоящее Время", kind: "independent", video: true, url: "https://www.youtube.com/feeds/videos.xml?user=currenttimetv" },
  { id: "kremlin-video", name: "Кремль", kind: "state", video: true, url: "https://www.youtube.com/feeds/videos.xml?user=kremlin" },
];

/* How many of one outlet's items are kept: TASS publishes a hundred a feed
   and would otherwise be the whole list. */
export const NEWS_PER_SOURCE = 8;
export const SUMMARY_CHARS = 220;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…" };
export function plain(text) {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n.toLowerCase()] !== undefined ? ENTITIES[n.toLowerCase()] : m))
    .replace(/\s+/g, " ")
    .trim();
}
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};
// A summary ends on a whole sentence where it can, on a whole word otherwise.
export function clip(text, max = SUMMARY_CHARS) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (stop > max * 0.4) return cut.slice(0, stop + 1);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

/* **What a piece is about, in English** (the owner, 2026-12-01: "you need to
   have some stuff in English to help the learner navigate… titles, dates and
   genres"). An outlet's own category, read into one of a few plain labels;
   one this table does not know is left unlabelled, never guessed. */
const TOPICS = [
  [/политик|власть|кремл|государств/i, "Politics"],
  [/в мире|мир\b|за рубежом|international|world/i, "World"],
  [/экономик|бизнес|финанс|рынк/i, "Economy"],
  [/армия|оборон|безопасност|войн|спецопер/i, "Security"],
  [/происшеств|криминал|чп\b/i, "Incidents"],
  [/обществ|россия|страна/i, "Society"],
  [/наук|космос|технолог/i, "Science"],
  [/спорт/i, "Sport"],
  [/культур|кино|музык|шоу|звезд/i, "Culture"],
  [/здоров|туризм|путешеств|авто|недвижим|образ жизни|еда|религ/i, "Lifestyle"],
];
export function topicOf(category) {
  const c = String(category || "");
  if (!c) return "";
  for (const [re, name] of TOPICS) if (re.test(c)) return name;
  return "";
}

/* **Significant news, not filler** (the owner: "articles should focus on more
   significant news pieces rather than dietary suggestions for how many
   mandarins one should eat"). A piece is left out when its topic is sport,
   culture or lifestyle, or when its headline is the advice-and-celebrity kind
   («врач назвал…», «диетолог рассказал…», a horoscope, a recipe), unless the
   headline also names something of state. A general feed carries both, and
   nothing in it says which is which but the words. */
const LIGHT_TOPICS = new Set(["Sport", "Culture", "Lifestyle"]);
const LIGHT = /диетолог|врач(и|а)?\s+(назвал|рассказал|объяснил|предупредил)|гастроэнтеролог|терапевт|рецепт|гороскоп|мандарин|похуде|лайфхак|питани[ея]|звезд[аы]\s|актрис|певиц|блогер|сериал|примет[аы]|назвал[аи]?\s+(способ|продукт|привычк)|полезн|вредн|погод[аеу]|синоптик|дачник|хозяйк/i;
const WEIGHTY = /Путин|Кремл|Трамп|Зеленск|Украин|войн|переговор|санкци|удар|обстрел|НАТО|Евросоюз|\bЕС\b|выбор|закон|суд\b|арест|правительств|президент|министр|ООН|Китай|Иран|Израил|Госдум|бюджет|ракет|беспилотник|БПЛА|договор|саммит/i;
export function significant(item) {
  const title = String(item.title || "");
  if (WEIGHTY.test(title)) return true;
  if (LIGHT_TOPICS.has(item.topic)) return false;
  return !LIGHT.test(title);
}

/* **The day's biggest stories** (the owner, 2026-12-03: "embed entire
   articles in the app… Maybe the 3-5 biggest stories of the day from varied
   outlets"). Nothing tells a feed which story is big, but the outlets do
   between them: a story several of them carry is a big one. A headline's
   words are cut to their first five letters (Russian endings vary, roots do
   not), and two headlines sharing STORY_SHARED of those are one story.
   → up to `n` articles, each `{ ...item, also: [other outlets] }`, the most
   widely carried first, never two of one story, one an outlet until every
   outlet has had a turn, and only from an outlet whose pages can be read. */
/* …and only a few, and only heavy ones (the owner, same day, on seeing five
   and a list under them: "Still too many… Just a few articles is fine… the
   heavy hitting ones not the random garbage ones"). A story makes the list
   when another outlet carries it too, or when its headline names something of
   state (WEIGHTY); nothing else, however recent. */
export const TOP_STORIES = 4;
export const STORY_SHARED = 2;
export const STORY_HOURS = 30;
const STOP = new Set(["котор", "после", "заяви", "сообщ", "росси", "также", "может", "будет", "более",
  "через", "своих", "сказа", "можно", "когда", "назва", "стало", "между", "около", "из-за", "время"]);
export function storyKeys(title) {
  const out = new Set();
  for (const w of String(title || "").toLowerCase().replace(/ё/g, "е").match(/[а-яa-z-]{4,}/g) || []) {
    const k = w.slice(0, 5);
    if (!STOP.has(k)) out.add(k);
  }
  return out;
}
const sharedKeys = (a, b) => { let n = 0; for (const k of a) if (b.has(k)) n++; return n; };
export function topStories(items, n = TOP_STORIES, now = Date.now()) {
  const unread = new Set(NEWS_SOURCES.filter((s) => s.unread).map((s) => s.id));
  const recent = (items || []).filter((it) => !it.video && !it.videoId && (!it.at || now - it.at < STORY_HOURS * 3600000));
  const keyed = recent.map((it) => ({ it, keys: storyKeys(it.title) }));
  const scored = keyed.filter((x) => !unread.has(x.it.source)).map((x) => {
    const also = new Set();
    for (const y of keyed) {
      if (y.it.source !== x.it.source && sharedKeys(x.keys, y.keys) >= STORY_SHARED) also.add(y.it.name);
    }
    return { ...x, also: [...also], weighty: WEIGHTY.test(x.it.title),
             score: also.size * 3 + (WEIGHTY.test(x.it.title) ? 1 : 0) - (now - (x.it.at || now)) / (12 * 3600000) };
  }).filter((x) => x.also.length || x.weighty).sort((a, b) => b.score - a.score);
  const picked = [];
  for (const round of [1, 2]) {
    for (const x of scored) {
      if (picked.length >= n) break;
      if (picked.some((p) => p.it === x.it || sharedKeys(p.keys, x.keys) >= STORY_SHARED)) continue;
      const fromHere = picked.filter((p) => p.it.source === x.it.source).length;
      if (fromHere >= round) continue;
      picked.push(x);
    }
  }
  return picked.map((x) => ({ ...x.it, also: x.also }));
}

/* When, for a row: how long ago inside a day, the date after it. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function when(at, now = Date.now()) {
  if (!at) return "";
  if (now - at < 24 * 3600000) return `${ago(at, now)} ago`;
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* A feed's text → [{ title, link, summary, at, videoId, topic }], as the feed orders
   them. An item with no title or no link is not an item. */
export function parseFeed(xml) {
  const text = String(xml || "");
  const out = [];
  const blocks = text.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  for (const b of blocks) {
    const title = plain(tag(b, "title"));
    let link = plain(tag(b, "link"));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? plain(m[1]) : ""; }
    if (!title || !/^https?:\/\//.test(link)) continue;
    const videoId = plain(tag(b, "yt:videoId")) || null;
    const summary = videoId ? "" : clip(plain(tag(b, "description") || tag(b, "summary")));
    const when = plain(tag(b, "pubDate") || tag(b, "published") || tag(b, "dc:date") || tag(b, "updated"));
    const at = when ? Date.parse(when) : NaN;
    const topic = topicOf(plain(tag(b, "category")));
    out.push({ title, link, summary: summary === title ? "" : summary, at: Number.isFinite(at) ? at : 0, videoId, topic });
  }
  return out;
}

/* Every source's items as one list, newest first, each knowing its source. */
export function mergeNews(bySource, per = NEWS_PER_SOURCE) {
  const out = [];
  for (const src of NEWS_SOURCES) {
    // A video channel's feed is its own choice of what matters; an outlet's
    // general feed is everything it printed, so that is where filler is cut.
    const kept = (bySource[src.id] || []).filter((it) => src.video || significant(it));
    for (const it of kept.slice(0, per)) {
      out.push({ ...it, source: src.id, name: src.name, kind: src.kind, video: !!src.video });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/* "5 min", "3 h", "2 d": how long ago, short enough for a row. */
export function ago(at, now = Date.now()) {
  if (!at) return "";
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} d`;
}

/* What a row is: something to read or something to watch. */
/* Articles are the top stories alone, read whole; videos are the list. */
export const NEWS_TYPES = [
  { id: "article", name: "Articles" },
  { id: "video", name: "Videos" },
];
/* How often the list is read again while the tab is open. */
export const NEWS_REFRESH_MS = 5 * 60000;

/* **An article's own text**, read out of its page on the phone the way a
   browser's reader view does: the paragraphs of the page's `<article>` (or
   `<main>`, or the whole body), with everything that is not prose taken out
   first. Nothing is fetched by a server of ours and nothing is kept. A page
   that yields under ARTICLE_MIN paragraphs was not read (a paywall, a script-
   built page), and the screen says so and offers the outlet's own page. */
export const ARTICLE_MIN = 2;
export const ARTICLE_MAX = 60;
const HAS_RU = /[А-Яа-яЁё]{3}/;
// A page's own furniture that arrives as a paragraph.
const NOT_PROSE = /Нажмите, чтобы|Эта ссылка открывает|Подпишитесь|Подписывайтесь|cookie|Все права защищены|Читайте также/i;
export function extractArticle(html) {
  let text = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|figure|button|iframe|template)[\s>][\s\S]*?<\/\1>/gi, " ");
  const title = plain(tag(text, "h1")) || plain(tag(text, "title"));
  const blocks = text.match(/<article[\s>][\s\S]*?<\/article>/gi) || text.match(/<main[\s>][\s\S]*?<\/main>/gi) || [text];
  // The longest: a page may carry teasers of other articles as `<article>` too.
  const body = blocks.slice().sort((a, b) => b.length - a.length)[0];
  const paragraphs = [];
  const seen = new Set();
  const take = (list) => {
    for (const m of list || []) {
      const p = plain(m);
      if (p.length < 40 || !HAS_RU.test(p) || seen.has(p) || NOT_PROSE.test(p)) continue;
      seen.add(p);
      paragraphs.push(p);
      if (paragraphs.length >= ARTICLE_MAX) break;
    }
  };
  take(body.match(/<p[\s>][\s\S]*?<\/p>/gi));
  // Some outlets (RIA) set their prose in classed blocks, not paragraphs.
  if (paragraphs.length < ARTICLE_MIN) {
    take(text.match(/<div[^>]*class="[^"]*(?:article__text|article-text|paragraph)[^"]*"[^>]*>[\s\S]*?<\/div>/gi));
  }
  return { title, paragraphs };
}

/* A paragraph → its sentences: a stop, then a space and a capital, a quote or
   a dash. An initial («В. Путин») or a short abbreviation does not end one. */
export function sentencesOf(text) {
  const out = [];
  let from = 0;
  const s = String(text || "");
  const re = /[.!?…]+[»")]?\s+(?=[А-ЯЁA-Z«"—–-])/g;
  let m;
  while ((m = re.exec(s))) {
    const end = m.index + m[0].length;
    const piece = s.slice(from, end).trim();
    const last = piece.split(/\s+/).pop() || "";
    if (/^[А-ЯЁA-Z]\.$/.test(last) || piece.length < 12) continue;
    out.push(piece);
    from = end;
  }
  const rest = s.slice(from).trim();
  if (rest) out.push(rest);
  return out;
}

export function checkNews() {
  const errors = [];
  const ids = new Set();
  for (const s of NEWS_SOURCES) {
    if (ids.has(s.id)) errors.push(`${s.id}: listed twice`);
    ids.add(s.id);
    if (!/^https:\/\//.test(s.url)) errors.push(`${s.id}: the feed must be https (Android refuses cleartext)`);
    if (s.kind !== "state" && s.kind !== "independent") errors.push(`${s.id}: kind`);
  }
  for (const kind of ["state", "independent"]) {
    for (const video of [false, true]) {
      if (!NEWS_SOURCES.some((s) => s.kind === kind && !!s.video === video)) {
        errors.push(`no ${kind} source ${video ? "to watch" : "to read"}`);
      }
    }
  }
  return errors;
}
