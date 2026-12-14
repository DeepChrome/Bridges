/* Does each listening conversation make sense? (the owner, 2026-12-14)
 *
 * *"I think we need to revisit the scenes and make sure they make sense… I've
 * noticed a lot of nonsense in the scripts… the one I just studied was talking
 * about monko not having a sack."* `check_scripts.mjs` proves a scene is at the
 * learner's level, the right length, its questions fair; nothing proved it is
 * a story. «Ice at the bus stop» passed every rule with Monka carrying a sack
 * that never mattered and a scheme nobody could follow by ear.
 *
 * A model reads each conversation as a listener would and answers in a fixed
 * shape: the plot in two sentences (if it cannot be told, it is not a plot),
 * then every line that does not follow from the one before it, an object or
 * plan set up and dropped, Russian a native would not say, an English that
 * does not match, a question the audio does not answer. `ok` or `rewrite`.
 *
 *   node tools/review_scenes.mjs                 # every conversation
 *   node tools/review_scenes.mjs core4:0 core5:6 # these
 *
 * The verdicts go to data/_work/scene_review.json, keyed by conversation and
 * stamped with a hash of its text, so an unchanged scene is not read twice.
 * The Anthropic key is read from backend/.dev.vars and never printed.
 */

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPTS = path.join(ROOT, "data", "curated", "scripts");
const OUT = path.join(ROOT, "data", "_work", "scene_review.json");
const MODEL = "claude-opus-5-5";
const PRICE = { in: 5, out: 25 };   // $ per million tokens, for the estimate only

const SYSTEM = `You are a story editor and a native Russian speaker reviewing short listening exercises for an app that teaches Russian to English-speaking beginners. Each exercise is a 30-60 second conversation between cartoon animal characters, heard once or twice, then five comprehension questions. The vocabulary is deliberately limited to what the learner has been taught, so plain and simple sentences are expected and are NOT a fault.

The recurring cast: Teddy (a small Yorkie puppy, the hero), his mother Nezha (a glamorous, loving rabbit), his father Yarik (a big soft-hearted wolf), and Monka (a goofy cosmonaut monkey who schemes to spoil the family's plans out of jealousy; every scheme backfires on him like the coyote's; never humiliated, secretly kind). Supporting: Belka (chatty squirrel, Nezha's friend), Tortila (wise old turtle), Gena (grumpy crocodile shopkeeper), Lisa (sly fox), Misha (warm bear: doctor, teacher, driver).

Judge the conversation as a listener who hears it, cannot see anything, and knows only the words spoken:
1. PLOT. Can you tell what happens in two plain sentences: who wants what, what goes wrong, how it ends? If you cannot, it fails.
2. FOLLOWING. Does every line answer or follow from the line before it? Flag any line that a person in that situation would not say at that moment.
3. SET-UP AND PAY-OFF. Flag every object, plan or claim that is introduced and then dropped or never explained (a sack nobody uses, a scheme whose point is never said aloud).
4. MONKA. If Monka is in it: is it clear by ear what he is trying to do, and is it clear how it turns round on him? Hinting is not enough; a beginner must be able to follow it.
5. RUSSIAN. Flag any sentence a native speaker would not say, wrong grammar, wrong aspect, wrong case, or an odd word choice. Simple is fine; wrong or unidiomatic is not.
6. ENGLISH. Flag any line whose English translation does not match the Russian.
7. QUESTIONS. Flag any question whose right answer is not actually said or clearly implied in the audio, or that has a second defensible answer.

Answer with JSON only, in exactly this shape:
{"plot":"two sentences","verdict":"ok" or "rewrite","problems":[{"line":3,"kind":"following|setup|monka|russian|english|question|plot","issue":"what is wrong, one sentence","fix":"a better line or approach, short"}]}
Line numbers are the numbers shown. Use "rewrite" when the plot fails, Monka's scheme cannot be followed, or there are three or more following/setup problems; otherwise "ok" with any smaller problems listed. Be strict: these are heard by real learners and nonsense teaches them nothing.`;

const has = (n) => process.argv.includes(n);

function apiKey() {
  const vars = fs.readFileSync(path.join(ROOT, "backend", ".dev.vars"), "utf8");
  const m = vars.match(/^ANTHROPIC_API_KEY\s*=\s*"?([^"\r\n]+)"?/m);
  if (!m) { console.error("no ANTHROPIC_API_KEY in backend/.dev.vars"); process.exit(2); }
  return m[1].trim();
}

export function loadScenes() {
  const out = [];
  for (const f of fs.readdirSync(SCRIPTS).filter((x) => x.endsWith(".json")).sort()) {
    const o = JSON.parse(fs.readFileSync(path.join(SCRIPTS, f), "utf8"));
    for (const [key, e] of Object.entries(o.lessons)) out.push({ key, chapter: o.chapter, ...e });
  }
  return out;
}

/* The conversation as the model is shown it: numbered lines with speaker,
   Russian and English, then the questions with the intended answer marked. */
export function sceneText(s) {
  const who = Object.fromEntries(s.cast.map((c) => [c.id, c.en]));
  const lines = s.lines.map((l, i) => `${i + 1}. ${who[l.s]}: ${l.ru}  [${l.en}]`).join("\n");
  const qs = (s.questions || []).map((q, i) =>
    `Q${i + 1}. ${q.ask}  options: ${q.options.map((o, k) => (k === q.answer ? `*${o}*` : o)).join(" / ")}`).join("\n");
  const intro = (s.intro || []).map((w) => `${w.ru} (${w.en})`).join(", ");
  return `Title: ${s.title}\nCast: ${s.cast.map((c) => c.en).join(", ")}\n`
    + (intro ? `New words shown before it plays: ${intro}\n` : "")
    + `\n${lines}\n\nQuestions (the intended answer is between asterisks):\n${qs}`;
}

const stamp = (s) => createHash("sha1").update(JSON.stringify([s.lines, s.questions])).digest("hex").slice(0, 12);

async function ask(content) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" },
        system: SYSTEM, messages: [{ role: "user", content }] }),
    });
    const j = await res.json();
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 5000 * attempt)); continue; }
    if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    const text = j.content.filter((c) => c.type === "text").map((c) => c.text).join("");
    const all = text.match(/\{[\s\S]*\}/g) || [];
    try {
      const v = JSON.parse(all[all.length - 1]);
      if (v && (v.verdict === "ok" || v.verdict === "rewrite") && Array.isArray(v.problems)) return { v, usage: j.usage || {} };
    } catch { /* asked again below */ }
  }
  throw new Error("no usable answer after three attempts");
}

async function main() {
  const keys = process.argv.slice(2).filter((a) => /^core\d+:\d+$/.test(a));
  const scenes = loadScenes().filter((s) => !keys.length || keys.includes(s.key));
  const file = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { scenes: {} };
  const todo = scenes.filter((s) => has("--again") || !file.scenes[s.key] || file.scenes[s.key].stamp !== stamp(s));
  console.log(`${scenes.length} conversations, ${todo.length} to read`);
  let spent = 0;
  await Promise.all(todo.map(async (s) => {
    const { v, usage } = await ask(sceneText(s));
    spent += ((usage.input_tokens || 0) * PRICE.in + (usage.output_tokens || 0) * PRICE.out) / 1e6;
    file.scenes[s.key] = { stamp: stamp(s), title: s.title, ...v };
  }));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  file.model = MODEL;
  fs.writeFileSync(OUT, JSON.stringify(file, null, 1) + "\n");
  for (const s of scenes) {
    const r = file.scenes[s.key];
    if (!r) continue;
    console.log(`\n${s.key}  ${r.verdict.toUpperCase()}  ${s.title}\n  plot: ${r.plot}`);
    for (const p of r.problems) console.log(`  ${String(p.line || "-").padStart(2)} ${p.kind}: ${p.issue}${p.fix ? `  -> ${p.fix}` : ""}`);
  }
  const bad = scenes.filter((s) => file.scenes[s.key] && file.scenes[s.key].verdict === "rewrite").map((s) => s.key);
  console.log(`\n${bad.length} to rewrite${bad.length ? `: ${bad.join(" ")}` : ""}  ($${spent.toFixed(2)} this run)`);
  if (has("--strict") && bad.length) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith("review_scenes.mjs")) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
