/* Which sentences drive mode may build towards (the owner, 2026-12-02: "some
 * of the sentences are so useless… «Какой ты мужчина» and «Она для тебя всё»
 * — a) unimportant and b) sounds weird").
 *
 * tools/review_sentences.mjs already drops what is broken or wrong. This asks
 * a different question of the short sentences a drive can use: would a
 * learner say or hear this in ordinary life? A drive spends two minutes on
 * each one, so a line that is correct but odd, poetic or melodramatic is two
 * minutes wasted. A model reads them in batches; the verdicts go to
 * data/curated/drive_lines.json, keyed by the folded sentence ("" is kept,
 * anything else the reason it is passed over), and build_site.py ships the
 * passed-over keys as `driveSkip`. Correct a verdict by hand in the file.
 *
 * The candidates are every pooled sentence (video lines included) of two to
 * ten words that core/drive.js `digestible` allows: a superset of what any
 * drive draws on. The Anthropic key is read from backend/.dev.vars and never
 * printed.
 *
 *   node tools/review_drive_lines.mjs [--dry-run] [--limit N] [--recheck]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPayload } from "./payload.mjs";
import { fold } from "../core/util.js";
import { digestible } from "../core/drive.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data", "curated", "drive_lines.json");
const MODEL = "claude-sonnet-5-5";
const BATCH = 80;
const PRICE = { in: 3, out: 15 };   // $ per million tokens

const SYSTEM = `You choose sentences for a hands-free audio course in Russian for English-speaking beginners, played in the car. Each sentence is taught for two minutes: heard, built up, repeated, recalled. So every one must be worth that time.

KEEP a sentence when a learner would plausibly say it or hear it in ordinary life: greetings, questions, requests, daily routine, shopping, food, travel, work, family, plans, feelings said plainly, simple statements about the world. Plain and simple is good. Common set phrases are good («Не за что», «Как дела?»).

SKIP it when it is:
- odd, melodramatic, poetic or sentimental ("She is everything to you", "What a man you are!", "My heart is yours");
- a line that only makes sense inside its video or story (names a scene, leans on missing context);
- trivia, a fact about a specific place or person, or a statement nobody would say;
- awkward or unnatural Russian, or an English that does not match;
- about violence, sex, illness in detail, or anything grim;
- a near-useless fragment ("And so it is", "Well, here").
When unsure whether a native speaker would actually say it in daily life, SKIP: there are plenty of sentences.

Answer with JSON only: {"skip":[{"id":12,"why":"melodramatic"}]} listing only the sentences to skip, each with a reason of at most six words.`;

const has = (n) => process.argv.includes(n);
const bare = (s) => String(s).replace(/[̀́]/g, "");

function apiKey() {
  const vars = fs.readFileSync(path.join(ROOT, "backend", ".dev.vars"), "utf8");
  const m = vars.match(/^ANTHROPIC_API_KEY\s*=\s*"?([^"\r\n]+)"?/m);
  if (!m) { console.error("no ANTHROPIC_API_KEY in backend/.dev.vars"); process.exit(2); }
  return m[1].trim();
}

async function ask(content) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, system: SYSTEM, messages: [{ role: "user", content }] }),
    });
    const j = await res.json();
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 4000 * attempt)); continue; }
    if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    const text = j.content.map((c) => c.text || "").join("");
    const all = text.match(/\{[\s\S]*\}/g) || [];
    let skip = null;
    try { skip = all.length ? JSON.parse(all[all.length - 1]).skip : null; } catch { skip = null; }
    if (Array.isArray(skip)) return { skip, usage: j.usage || {} };
  }
  throw new Error("no usable answer after three attempts");
}

export function driveCandidates(payload) {
  const out = new Map();
  for (const row of (payload.speech && payload.speech.rows) || []) {
    if (!row || !row[1] || !/\s/.test(String(row[0]).trim()) || !digestible(row[0], 10)) continue;
    const key = fold(row[0]);
    if (!out.has(key)) out.set(key, { key, ru: row[0], en: row[1] });
  }
  return [...out.values()];
}

async function main() {
  const payload = loadPayload(ROOT);
  const file = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  const reviewed = file.reviewed || {};
  const all = driveCandidates(payload);
  const limit = has("--limit") ? Number(process.argv[process.argv.indexOf("--limit") + 1]) : Infinity;
  const todo = all.filter((s) => (has("--recheck") ? !!reviewed[s.key] : !(s.key in reviewed))).slice(0, limit);
  const chars = todo.reduce((n, s) => n + s.ru.length + s.en.length + 8, 0);
  const estimate = (chars / 3 + (todo.length / BATCH) * 700) / 1e6 * PRICE.in + (todo.length * 5) / 1e6 * PRICE.out;
  console.log(`${all.length} sentences a drive may use; ${todo.length} to read, about $${estimate.toFixed(2)}`);
  if (has("--dry-run") || !todo.length) return;

  let spent = 0, skipped = 0;
  const save = () => fs.writeFileSync(OUT, JSON.stringify({
    _: "tools/review_drive_lines.mjs: the short sentences drive mode may build towards, read by a model for whether a learner would say or hear them in daily life. Keyed by the folded sentence; \"\" is kept, anything else is why drive mode passes it over. build_site.py ships the passed-over keys as driveSkip. Correct a verdict by hand.",
    model: MODEL, reviewed,
  }, null, 1) + "\n");
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const { skip, usage } = await ask(batch.map((s, k) => `${k} | ${bare(s.ru)} | ${s.en}`).join("\n"));
    spent += ((usage.input_tokens || 0) * PRICE.in + (usage.output_tokens || 0) * PRICE.out) / 1e6;
    const why = new Map(skip.filter((d) => Number.isInteger(d.id) && batch[d.id]).map((d) => [d.id, String(d.why || "skipped").slice(0, 80)]));
    batch.forEach((s, k) => { reviewed[s.key] = why.get(k) || ""; });
    skipped += why.size;
    save();
    console.log(`${Math.min(i + BATCH, todo.length)}/${todo.length}  skipped ${skipped}  $${spent.toFixed(3)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e.message); process.exit(1); });
