/* POST /v1/translate — speak Russian, read it back in English (2026-09-22).
 *
 * What is worth testing here is the one rule that makes this a tool rather
 * than a lesson: it translates what was *said*, it does not repair it. The
 * validator cannot enforce that on its own (only the prompt can ask for it),
 * so what is asserted is the prompt's instruction, the caps, and the route.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTranslate, translateMessage, SYSTEM_TRANSLATE, SYSTEM_TRANSLATE_EN, validateRead, checkRead, READ_LINES } from "../src/translate.js";
import { handle } from "../src/index.js";

const TOKEN = "test-app-token-0123456789";
function fakeKv() {
  const store = new Map();
  return { store, async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); } };
}
const env = (over = {}) => ({ APP_TOKEN: TOKEN, ANTHROPIC_API_KEY: "sk-test", MODEL: "m",
  DAILY_CAP: "300", USAGE: fakeKv(), ...over });
const req = (body, headers = {}) => new Request("https://x/v1/translate", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const auth = { authorization: `Bearer ${TOKEN}` };
const upstream = (texts) => {
  const calls = [];
  return { calls, fetch: async (url, init) => {
    calls.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ content: [{ type: "text", text: texts[Math.min(calls.length - 1, texts.length - 1)] }],
      usage: { input_tokens: 40, output_tokens: 20 } }), { status: 200 });
  } };
};

test("a translation with nothing to remark on passes, note and all", () => {
  const r = validateTranslate({ en: "I want tea." });
  assert.equal(r.ok, true);
  assert.equal(r.value.en, "I want tea.");
  assert.equal(r.value.note, "");            // absent is empty, not a failure
});

test("a translation that runs on is refused, and so is a long note", () => {
  const long = new Array(61).fill("word").join(" ");
  assert.match(validateTranslate({ en: long }).errors.join(" "), /over 60 words/);
  assert.match(validateTranslate({ en: "ok", note: long }).errors.join(" "), /over 12 words/);
  assert.match(validateTranslate({ note: "x" }).errors.join(" "), /en: not a string/);
  assert.equal(validateTranslate("nope").ok, false);
});

test("dashes never reach the app", () => {
  const r = validateTranslate({ en: "I want tea — strong tea.", note: "heard as — maybe" });
  assert.equal(r.ok, true);
  assert.equal(/—/.test(r.value.en + r.value.note), false);
});

/* The rule the whole feature turns on. A learner using this as a phrasebook is
   badly served by an answer that quietly repairs their Russian and translates
   the repair: they would never learn they had said something else. */
test("the prompt says to translate what was said and not to correct it, teach or praise", () => {
  assert.match(SYSTEM_TRANSLATE, /Do not correct it/i);
  assert.match(SYSTEM_TRANSLATE, /No teaching, no praise/i);
  assert.match(SYSTEM_TRANSLATE, /no punctuation and no capitals/i);
  assert.equal(translateMessage({ ru: " я хочу чай " }), "Transcript: я хочу чай");
});

test("POST /v1/translate: 401 without a token, 400 without Russian, and the answer through", async () => {
  assert.equal((await handle(req({ ru: "я хочу чай" }), env())).status, 401);
  assert.equal((await handle(req({ ru: "   " }, auth), env())).status, 400);

  const up = upstream([JSON.stringify({ en: "I want tea.", note: "" })]);
  const r = await handle(req({ ru: "я хочу чай" }, auth), env(), { fetch: up.fetch });
  const body = await r.json();
  assert.equal(body.ok, true);
  assert.equal(body.en, "I want tea.");
  assert.equal(up.calls[0].max_tokens, 300);
  assert.match(up.calls[0].messages[0].content, /я хочу чай/);
});

/* The other direction (2026-09-23): an English speaker's words come back as
   Russian for the phone to read to the Russian speaker. The prompt swaps and
   the validator asks for Cyrillic — a Latin reply is a transliteration or the
   English handed back, and the Russian voice would read either as noise. */
test("English in: the interpreter prompt, Russian out, Cyrillic required, stress marks dropped", async () => {
  assert.match(SYSTEM_TRANSLATE_EN, /Do not correct it/i);
  assert.match(SYSTEM_TRANSLATE_EN, /no stress marks/i);
  assert.equal(translateMessage({ en: " where is the station " }), "Transcript: where is the station");

  assert.match(validateTranslate({ ru: "gde vokzal" }, "ru").errors.join(" "), /not in Cyrillic/);
  assert.equal(validateTranslate({ ru: "", note: "not English" }, "ru").ok, true);
  const r = validateTranslate({ ru: "Где вокза́л?" }, "ru");
  assert.equal(r.ok, true);
  assert.equal(r.value.ru, "Где вокзал?");
  assert.equal(r.value.en, undefined);

  const up = upstream([JSON.stringify({ ru: "Где вокзал?", note: "" })]);
  const res = await handle(req({ en: "where is the station" }, auth), env(), { fetch: up.fetch });
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.ru, "Где вокзал?");
  assert.match(up.calls[0].system[0].text, /interpret spoken English into Russian/);
  assert.match(up.calls[0].messages[0].content, /where is the station/);
  // A Russian request still gets the Russian-in prompt.
  const up2 = upstream([JSON.stringify({ en: "Tea.", note: "" })]);
  await handle(req({ ru: "чай" }, auth), env(), { fetch: up2.fetch });
  assert.match(up2.calls[0].system[0].text, /translate spoken Russian into English/);
});

/* It shares the feedback counter, so it is bounded by a budget that already
   exists rather than by a new one nobody set. */
test("it counts against the feedback cap", async () => {
  const e = env({ DAILY_CAP: "1" });
  const up = upstream([JSON.stringify({ en: "Tea." })]);
  assert.equal((await handle(req({ ru: "чай" }, auth), e, { fetch: up.fetch })).status, 200);
  const second = await handle(req({ ru: "чай" }, auth), e, { fetch: up.fetch });
  assert.equal(second.status, 429);
});

test("an article's lines come back one English line each, or not at all", async () => {
  assert.equal(checkRead({ lines: [] }) !== null, true);
  assert.equal(checkRead({ lines: Array.from({ length: READ_LINES + 1 }, () => "а") }) !== null, true);
  assert.equal(checkRead({ lines: ["Первая строка.", "Вторая."] }), null);
  assert.equal(validateRead({ en: ["One."] }, 2).ok, false);          // a line dropped
  assert.equal(validateRead({ en: ["One.", ""] }, 2).ok, false);
  assert.deepEqual(validateRead({ en: ["One.", "Two."] }, 2).value, { en: ["One.", "Two."] });
  assert.equal(translateMessage({ lines: ["Раз.", "Два."] }), "1. Раз.\n2. Два.");
  const up = upstream(['{"en":["First line.","Second."]}']);
  const e = env();
  const res = await handle(req({ lines: ["Первая строка.", "Вторая."] }, auth), e, { fetch: up.fetch, now: () => new Date("2026-12-01T10:00:00Z") });
  const out = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(out.en, ["First line.", "Second."]);
  assert.match(JSON.stringify(up.calls[0].system), /numbered lines/);
  // A refused shape is a 400, and costs nothing upstream.
  const bad = await handle(req({ lines: [""] }, auth), e, { fetch: up.fetch, now: () => new Date("2026-12-01T10:00:00Z") });
  assert.equal(bad.status, 400);
  assert.equal(up.calls.length, 1);
});
