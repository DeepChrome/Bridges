/* How often each form of a word is really said — what a form drill weighs a
 * cell by.
 *
 * The owner, 2026-11-28: *"pharmacy in the instrumental is maybe somewhat
 * rare? I think exposure to the most common forms of words would be helpful…
 * definitely weight the most common forms over extremely rare forms. The
 * overall theme should be to be pragmatic and practical… Not test fringe use
 * cases."* Every drill that asked a word for a form drew the cell uniformly,
 * so «апте́ками» was as likely as «в апте́ке».
 *
 * Two measurements, both of the 321 videos' speech (build_site.py `ff`,
 * 330,000 tokens resolved through §23's form rule):
 *
 *  - the word's own forms: «друзья́» 367, «друзе́й» 63, «дру́гу» 6;
 *  - `PRIOR`, the share each cell takes across every word of its class — a
 *    noun is in the nominative or accusative singular 45 % of the time and in
 *    the dative plural 1 %. Measured once and written down: it is a fact about
 *    Russian, and reading it off four thousand paradigms at start-up would
 *    cost a hydration of every table for a constant.
 *
 * A cell's weight is the word's own share, pulled towards the prior by
 * `PRIOR_K` observations, so a word said three times follows the language and
 * a word said three hundred times follows itself. A form shared by several
 * cells («кни́ги»: genitive singular, nominative and accusative plural) has
 * its count split between them in the prior's proportions. Nothing is ever
 * weightless (`FLOOR`): rare is rare, not absent.
 *
 * No DOM, no storage (§20a). */
import { fold } from "./util.js";

export const PRIOR_K = 8;
export const FLOOR = 0.004;

const CASES = ["Nominative", "Accusative", "Genitive", "Prepositional", "Dative", "Instrumental"];
const row = (vals) => Object.fromEntries(CASES.map((c, k) => [c, vals[k]]));
/* Shares within one table, by row label then column label. */
export const PRIOR = {
  "noun|Declension": {
    Singular: row([0.261, 0.187, 0.098, 0.096, 0.049, 0.040]),
    Plural: row([0.090, 0.067, 0.064, 0.021, 0.010, 0.017]),
  },
  "adjective|Declension": {
    Masculine: row([0.095, 0.118, 0.023, 0.047, 0.008, 0.015]),
    Feminine: row([0.109, 0.047, 0.022, 0.022, 0.021, 0.022]),
    Neuter: row([0.040, 0.041, 0.023, 0.047, 0.008, 0.015]),
    Plural: row([0.084, 0.110, 0.027, 0.027, 0.015, 0.017]),
  },
  "verb|Present / Future": { "*": { "я": 0.242, "ты": 0.062, "он / она": 0.344, "мы": 0.117, "вы": 0.092, "они": 0.143 } },
  "verb|Past": { "*": { "он": 0.331, "она": 0.227, "оно": 0.168, "они": 0.275 } },
  "verb|Imperative": { "*": { "ты": 0.249, "вы": 0.751 } },
};

const formsIn = (cell) => (Array.isArray(cell) ? cell : [cell]).filter(Boolean);

/* The prior for one cell of one table, or null where nothing was measured
   (pronouns, numerals, short forms: each cell then counts alike). */
export function priorOf(pos, table, ri, ci) {
  const p = PRIOR[`${pos === "possessive" ? "adjective" : pos}|${table.title}`];
  if (!p) return null;
  const r = table.rows[ri][0], c = table.columns[ci] || "";
  const by = p[c] || p["*"];
  return by && by[r] !== undefined ? by[r] : null;
}

export function makeFormFreq({ L, FF }) {
  const ff = FF || {};
  const memo = new Map();

  /* One word's tables as weights: Map "title|ri|ci" → share of that table. */
  function sharesOf(i) {
    if (memo.has(i)) return memo.get(i);
    const w = L[i];
    const out = new Map();
    if (w && w.t) {
      const counts = ff[i] || ff[String(i)] || {};
      // Every cell, with its prior; then each form's count split between the
      // cells that hold it, in the priors' proportions.
      const cells = [];
      const holders = new Map();
      for (const t of w.t) {
        t.rows.forEach((r, ri) => {
          for (let ci = 1; ci < r.length; ci++) {
            const forms = [...new Set(formsIn(r[ci]).map(fold))];
            if (!forms.length) continue;
            const prior = priorOf(w.p, t, ri, ci);
            const cell = { t, key: `${t.title}|${ri}|${ci}`, forms, prior, n: 0 };
            cells.push(cell);
            for (const f of forms) { if (!holders.has(f)) holders.set(f, []); holders.get(f).push(cell); }
          }
        });
      }
      for (const [f, hs] of holders) {
        const n = counts[f] || 0;
        if (!n) continue;
        const sum = hs.reduce((s, c) => s + (c.prior || 0.02), 0);
        for (const c of hs) c.n += n * (c.prior || 0.02) / sum;
      }
      const byTable = new Map();
      for (const c of cells) {
        if (!byTable.has(c.t)) byTable.set(c.t, []);
        byTable.get(c.t).push(c);
      }
      for (const list of byTable.values()) {
        const total = list.reduce((s, c) => s + c.n, 0);
        const even = 1 / list.length;
        for (const c of list) {
          const prior = c.prior === null ? even : c.prior;
          out.set(c.key, Math.max(FLOOR, (c.n + PRIOR_K * prior) / (total + PRIOR_K)));
        }
      }
    }
    memo.set(i, out);
    return out;
  }

  /* How much of the word's use of this table is this cell: 0–1. `ci` counts
     the label column, as `table.columns` does. */
  function cellWeight(i, table, ri, ci) {
    if (!table) return FLOOR;
    const v = sharesOf(i).get(`${table.title}|${ri}|${ci}`);
    return v === undefined ? FLOOR : v;
  }

  /* One of `list`, in proportion to `weight(item)`. */
  function draw(list, weight, rng = Math.random) {
    if (!list || !list.length) return null;
    const ws = list.map((x) => { const v = Number(weight(x)); return Number.isFinite(v) && v > 0 ? v : FLOOR; });
    let r = rng() * ws.reduce((a, b) => a + b, 0);
    for (let k = 0; k < list.length; k++) { r -= ws[k]; if (r <= 0) return list[k]; }
    return list[list.length - 1];
  }

  /* How often the word itself is said, all forms together. */
  const said = (i) => { const c = ff[i] || ff[String(i)]; let n = 0; for (const k in c || {}) n += c[k]; return n; };

  /* How often one form of the word is said. */
  const formSaid = (i, form) => { const c = ff[i] || ff[String(i)]; return (c && c[fold(form)]) || 0; };

  return { cellWeight, draw, said, formSaid };
}
