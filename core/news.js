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
  { id: "all", name: "All" },
  { id: "independent", name: "Independent" },
  { id: "state", name: "State" },
];

export const NEWS_SOURCES = [
  { id: "bbc", name: "BBC", kind: "independent", url: "https://feeds.bbci.co.uk/russian/rss.xml" },
  { id: "dw", name: "DW", kind: "independent", url: "https://rss.dw.com/rdf/rss-ru-all" },
  { id: "meduza", name: "Meduza", kind: "independent", url: "https://meduza.io/rss/all" },
  { id: "svoboda", name: "Радио Свобода", kind: "independent", url: "https://www.svoboda.org/api/z-pqpiev-qpp" },
  { id: "tass", name: "ТАСС", kind: "state", url: "https://tass.ru/rss/v2.xml" },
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

/* A feed's text → [{ title, link, summary, at, videoId }], as the feed orders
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
    out.push({ title, link, summary: summary === title ? "" : summary, at: Number.isFinite(at) ? at : 0, videoId });
  }
  return out;
}

/* Every source's items as one list, newest first, each knowing its source. */
export function mergeNews(bySource, per = NEWS_PER_SOURCE) {
  const out = [];
  for (const src of NEWS_SOURCES) {
    for (const it of (bySource[src.id] || []).slice(0, per)) {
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
