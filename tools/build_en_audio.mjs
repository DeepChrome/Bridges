/* The English drive mode speaks, bought in one voice (2026-12-02).
 *
 * Drive mode reads every prompt in English — a word's meaning, a group's name,
 * a sentence's translation — and until now the phone read them, in what the
 * owner called "really robotic, like typical Google Translate text to speech".
 * He compared OpenAI and ElevenLabs by ear and chose ElevenLabs, Matilda for
 * English. This buys exactly the English the course's drives speak: it builds
 * the same drives the app does (core/drive.js makeCourseDrives), so a clip is
 * never bought for a prompt no drive says, nor missed for one it does. The
 * daily mix (Today) draws on lines outside the course drives; those fall back
 * to the phone's voice, as everything did before.
 *
 * Keyed by a hash of voice, model, speed and text, like the Russian clips, into
 * data/en_audio/ with a manifest of text → clip. The clips cost money and are
 * committed; build_word_assets.mjs ships them.
 *
 *   node tools/build_en_audio.mjs --dry-run     # what it would buy, in characters
 *   node tools/build_en_audio.mjs [--jobs 4] [--limit N]
 *
 * ELEVENLABS_API_KEY from the environment, never printed (rule 20.11). */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadPayload } from "./payload.mjs";
import { durationMs } from "./mp3.mjs";
import { fold } from "../core/util.js";
import { makeCourseDrives, TASK_CUES } from "../core/drive.js";
import { lessonWordsOf, lessonCountOf } from "../core/questions.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "en_audio");
const MANIFEST = join(OUT, "manifest.json");
export const EN_VOICE = { voice: "XrExE9yKIg1WjnnlVkGX", model: "eleven_multilingual_v2", speed: 0.9 };   // Matilda
export const enClipId = (text) => createHash("sha1")
  .update(`eleven|${EN_VOICE.voice}|${EN_VOICE.model}|${EN_VOICE.speed}|${text}`).digest("hex").slice(0, 16);

const flag = (n) => process.argv.includes(n);
const arg = (n, d) => (flag(n) ? process.argv[process.argv.indexOf(n) + 1] : d);

/* The route as the app reads it (native/src/data.js STAGES). */
export function stagesOf(payload) {
  const out = [];
  for (const p of payload.path || []) {
    const u = payload.units[p.u];
    if (p.c === 0 || !out.length) out.push({ core: u, branches: [] });
    else out[out.length - 1].branches.push(u);
  }
  return out;
}

/* What the drives speak in English, each text once, with the chapter it is
   first heard in (so build_word_assets can pack it beside that chapter). */
export function englishOfDrives(payload) {
  const words = JSON.parse(readFileSync(join(ROOT, "data", "word_audio", "manifest.json"), "utf8")).files || {};
  const recorded = new Set(Object.keys(words).map((k) => fold(k)));
  const course = makeCourseDrives({
    stages: stagesOf(payload), speech: payload.speech, ix: payload.index, lemmas: payload.lemmas,
    skip: new Set(payload.driveSkip || []),
    lessonWords: (u, i) => lessonWordsOf(u, i, 6), lessonCount: (u) => lessonCountOf(u, 6),
    has: (ru) => recorded.has(fold(ru)),
  });
  const out = new Map();
  const add = (text, chapter) => {
    const t = String(text || "").trim();
    if (t && /[a-z]/i.test(t) && !out.has(t)) out.set(t, chapter || null);
  };
  // What a drive says before a task (core/drive.js TASK_CUES), heard from the first drive.
  for (const c of Object.values(TASK_CUES)) add(c, 1);
  for (const e of course.episodes) {
    for (const g of e.groups || []) { add(g.name, e.chapter); for (const it of g.items) add(it.en, e.chapter); }
    for (const t of e.targets) { add(t.en, e.chapter); for (const w of t.words) add(w.en, e.chapter); }
  }
  for (const id in payload.films || {}) {
    for (const part of payload.films[id].parts || []) {
      for (const m of part.moments || []) {
        if (!m.ru || !m.en) continue;
        const t = course.targetOf(m);
        add(t.en, null);
        for (const w of t.words) add(w.en, null);
      }
    }
  }
  return out;
}

async function synth(text, key) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${EN_VOICE.voice}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: EN_VOICE.model,
                             voice_settings: { stability: 0.55, similarity_boost: 0.75, speed: EN_VOICE.speed } }),
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const why = `${res.status} ${(await res.text()).slice(0, 200)}`;
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 3000 * attempt)); continue; }
    throw new Error(why);
  }
}

async function main() {
  const payload = loadPayload(ROOT);
  const texts = englishOfDrives(payload);
  mkdirSync(OUT, { recursive: true });
  const prior = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : { files: {}, ms: {}, chapter: {} };
  const have = new Set(readdirSync(OUT).filter((f) => f.endsWith(".mp3")).map((f) => f.slice(0, -4)));
  /* What is heard first goes first: a run cut short by the allowance has
     voiced the early chapters, and the rest wait for next month. */
  const order = [...texts].sort((a, b) => (a[1] || 99) - (b[1] || 99));
  const todo = order.filter(([t]) => !have.has(enClipId(t))).slice(0, Number(arg("--limit", Infinity)));
  const chars = todo.reduce((n, [t]) => n + t.length, 0);
  console.log(`${texts.size} English texts the drives speak; ${todo.length} to buy, ${chars} characters`);
  if (flag("--dry-run") || !todo.length) { if (!todo.length) write(prior, texts, have); return; }

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) { console.error("ELEVENLABS_API_KEY is not set. It belongs in the environment, never in the repo."); process.exit(2); }
  let bought = 0, failed = 0, spent = false;
  const queue = todo.slice();
  const one = async ([t]) => {
    try {
      const id = enClipId(t);
      writeFileSync(join(OUT, id + ".mp3"), await synth(t, key));
      have.add(id);
      if (++bought % 250 === 0) console.log(`   ${bought} of ${todo.length}`);
    } catch (e) {
      failed++;
      console.log(`   !! ${t}: ${e.message}`);
      if (/quota_exceeded|payment_required|^40[12] /i.test(e.message)) spent = true;   // not a busy service (concurrent_limit_exceeded)
    }
  };
  const worker = async () => { for (let m; !spent && (m = queue.shift());) await one(m); };
  await Promise.all(Array.from({ length: Math.max(1, Number(arg("--jobs", 1)) || 1) }, worker));
  if (spent) console.log("   !! stopped: the allowance or the key refused; what was bought is kept");
  write(prior, texts, have);
  console.log(`bought ${bought}, failed ${failed}`);
  if (failed) process.exitCode = 1;
}

/* The manifest: every text with a clip on disk, its length, and the chapter it
   is first heard in. Written whole from what is on disk. */
function write(prior, texts, have) {
  const files = {}, ms = {}, chapter = {};
  for (const [t, ch] of texts) {
    const id = enClipId(t);
    if (!have.has(id)) continue;
    files[t] = id;
    ms[id] = (prior.ms && prior.ms[id]) || durationMs(join(OUT, id + ".mp3"));
    if (ch) chapter[t] = ch;
  }
  writeFileSync(MANIFEST, JSON.stringify({
    source: "ElevenLabs", voice: `${EN_VOICE.voice} (Matilda) ${EN_VOICE.model} speed ${EN_VOICE.speed}`,
    note: "The English drive mode speaks (tools/build_en_audio.mjs): text as spoken → clip id. chapter: where it is first heard.",
    files, ms, chapter,
  }, null, 1));
}

if (process.argv[1] && process.argv[1].endsWith("build_en_audio.mjs")) await main();
