/* The Bridges Worker (ROADMAP Phases 4 and 6).
 *
 * Model routes, one job each. POST /v1/feedback grades one spoken sentence;
 * POST /v1/talk takes the tutor's turn in a short conversation; POST /v1/translate reads a sentence back in the
 * other language; POST /v1/explain says why a wrong answer was wrong; POST
 * /v1/tutor is the free conversation with a tutor who knows the learner
 * (2026-09-26). All hold the Anthropic key so the app
 * never does, check the caller's bearer token, refuse past a daily cap of their
 * own, ask the model, validate the reply against a schema (retrying once), and
 * log token counts to KV. POST /v1/register is the one route without a token:
 * it is where an install gets one (ROADMAP 13.39). That is all this Worker does.
 *
 * What it never does: store audio (none is sent — the app sends a transcript),
 * store learner state or a conversation (the app sends the whole exchange each
 * turn), or keep anything beyond the day's counters, the token records and the
 * token log.
 *
 * `handle` takes its dependencies as arguments so the tests run it in plain Node
 * with a fake KV and a fake fetch; the default export is what Cloudflare calls.
 */

import { validate, extractJson } from "./schema.js";
import { SYSTEM, userMessage, RETRY_NUDGE } from "./prompt.js";
import { SYSTEM_TALK, talkMessage, validateTalk, SYSTEM_HINT, hintMessage, validateHint,
         SYSTEM_REVIEW, reviewMessage, validateReview } from "./talk.js";
import { SYSTEM_TRANSLATE, SYSTEM_TRANSLATE_EN, translateMessage, validateTranslate, direction,
         SYSTEM_READ, isRead, checkRead, validateRead } from "./translate.js";
import { SYSTEM_EXPLAIN, explainMessage, validateExplain } from "./explain.js";
import { SYSTEM_ASK, SYSTEM_APP, askMessage, checkAsk, validateAsk } from "./ask.js";
import { SYSTEM_TUTOR, tutorMessage, validateTutor } from "./tutor.js";
import { capsFor, planOf, COUNTER_OF, PLANS, PLAN_NAMES } from "../../core/plans.js";
import { callDO, SyncAccount, Pairings } from "./sync.js";
import { parseToken, makeToken, isPairCode } from "../../core/sync.js";

/* The Durable Object classes have to be exported from the Worker's main
   module for the platform to find them (wrangler.toml names them). */
export { SyncAccount, Pairings };

/* Sync (2026-11-07, src/sync.js). Accounts an install may open a day — one
   per profile is the normal case — and pairing codes an address may ask for. */
const SYNC_ACCOUNTS_CAP = 10;
const PAIR_IP_CAP = 20;

const API = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
/* Per attempt, and there are up to three: 30 s at worst, which the app's own
   timeout (native/src/lib/feedback.js) must outlast, or an answer the learner
   paid for arrives after the app has given up on it. Haiku answers in 1–3 s;
   ten is a stall. */
const UPSTREAM_TIMEOUT_MS = 10000;
const DEFAULT_CAP = 300;
const DEFAULT_TALK_CAP = 240;         // a runaway backstop, not a budget (was 3 sessions of 12)
const DAY_TTL = 60 * 60 * 48;

/* Registration (ROADMAP 13.39). A public build carries no token at all: the
   first time it needs the Worker it asks here, and what it gets is an ordinary
   KV user record — the shape tools/user.mjs writes by hand — with the caps a
   stranger is given. Anyone can call it, by definition, so three limits stand
   where the bearer token would: registrations per address per day,
   registrations per day in all, and GLOBAL_DAILY_CAP (DEFAULT_GLOBAL_CAP here),
   which bounds what every registered install together can spend whatever
   the number of tokens. The
   owner's own token is outside that ceiling: it is his budget, not theirs.
   At Haiku's prices a model call is a fraction of a cent, so the default
   ceiling is a few dollars a day at the very worst. */
const REGISTER_IP_CAP = 5;
const REGISTER_DAILY_CAP = 100;
/* **A day's worth of real use, not a taste of it** (2026-09-26). These were
   100 and 60, set when a "turn" meant one scenario exchange somebody typed
   into. Conversation mode spends a talk turn every time the learner stops
   speaking, so the owner hit 60 inside one sitting and was told to come back
   tomorrow — on his own app, because a public build carries no owner token
   and registers as a stranger like anyone else (13.39). The per-user numbers
   are friction, not the budget: `GLOBAL_DAILY_CAP` below is what actually
   bounds the bill, and at Haiku's prices it is a few dollars a day at the
   very worst. */
/* **Since 2026-09-29 a registered install has a plan** (core/plans.js): Free
   is a taste of each AI feature a day, Premium a day's real use, priced off
   this Worker's own token log. A record's `plan` decides its caps whenever it
   is read — so a change to the plan table reaches every install at once, the
   lesson of the stale caps above — and a record with none is Free. */
export const REGISTERED_CAPS = capsFor("free");
const DEFAULT_GLOBAL_CAP = 1500;

/* A token minted by hand before plans kept caps under the two old names:
   `feedback` covered every short call and `talk` every conversational one.
   Read into the new counters rather than silently dropped to Free. */
function legacyCaps(caps) {
  if (!caps) return null;
  if (!("feedback" in caps || "talk" in caps) || "conversation" in caps) return caps;
  const short = caps.feedback, talk = caps.talk;
  return { conversation: talk, review: talk, explain: short, feedback: short, translate: short, read: short };
}

/* A number is a number, including zero. `parseInt(v) || dflt` read a ceiling
   of "0" — the way to stop all spending — as unset and applied the default:
   the same bug §30d fixed for per-user caps, still alive here (found
   2026-10-01 by the test for the global refusal). */
const envInt = (v, dflt) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : dflt; };

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8" },
});

const dayKey = (now) => now.toISOString().slice(0, 10);
/* When today's counters roll over: the next 00:00 UTC, as an ISO instant, so
   the app can say it in the learner's own time rather than "00:00 UTC". */
const resetsAt = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

/* Constant-time-enough comparison for a bearer token: lengths differ → false
   without comparing; same length → every byte is compared. */
function tokenMatches(given, expected) {
  if (!given || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/* Who is calling (ROADMAP P8.4). The owner's APP_TOKEN secret is one user; any
   other bearer token is looked up in KV under `user:<token>`, written there by
   backend/tools/user.mjs as { id, caps: { feedback, talk }, revoked }. A revoked
   record refuses like an unknown one; deleting the key does the same. Nothing
   else is stored about a user — the counters and the token log carry the id. */
const MIN_TOKEN = 16;
async function identify(given, env) {
  if (env.APP_TOKEN && tokenMatches(given, env.APP_TOKEN)) return { id: "owner", caps: null, plan: "owner" };
  if (!given || given.length < MIN_TOKEN) return null;
  let rec = null;
  try { rec = JSON.parse((await env.USAGE.get(`user:${given}`)) || "null"); } catch (e) { rec = null; }
  if (!rec || rec.revoked || !rec.id) return null;
  /* **A registered install follows the current policy, not the policy it was
     minted under.** The caps are written into the record at registration, so
     raising them only reached installs that registered afterwards — the
     owner's phone kept the 60 talk turns it was given in September and went
     on being refused after the limit was raised (2026-09-26). A token minted
     by hand (backend/tools/user.mjs) keeps the caps it was given, because
     those were chosen for that person. */
  if (rec.plan || rec.via === "register") {
    /* During the beta every registered install gets Premium's allowance
       (the owner, 2026-10-02: "I'm okay with them going a little crazy with
       the AI while they're learning"); GLOBAL_DAILY_CAP still bounds the
       bill. BETA_PREMIUM off, and each install is back on its own plan. */
    const plan = env.BETA_PREMIUM === "true" && rec.via === "register" ? "premium" : planOf(rec.plan);
    return { id: String(rec.id), caps: capsFor(plan), plan, token: given, rec };
  }
  return { id: String(rec.id), caps: legacyCaps(rec.caps || null), plan: "custom" };
}

/* One daily counter: read, compare, write. Not atomic, which is fine for a
   phone or a few and wrong for a fleet; every cap here is a backstop against a
   bug in a loop or a scripted abuser, not a billing system. Returns whether
   the request is under the cap; over it, nothing is written. */
async function tick(env, key, cap) {
  const count = parseInt(await env.USAGE.get(key), 10) || 0;
  if (count >= cap) return false;
  await env.USAGE.put(key, String(count + 1), { expirationTtl: DAY_TTL });
  return true;
}

/* A unit handed back. The counters are ticked *before* the model is called —
   checking after would let concurrent requests run past the cap — so a request
   that gave the learner nothing returns its unit: an upstream error, a reply
   that never parsed, or a refusal by the global ceiling after the user's own
   counter had already moved. On Free one glitch was a third of the day's
   explanations (the review, 2026-10-01). */
async function untick(env, key) {
  const count = parseInt(await env.USAGE.get(key), 10) || 0;
  if (count > 0) await env.USAGE.put(key, String(count - 1), { expirationTtl: DAY_TTL });
}

/* Web Crypto's randomness, base64url so the token is one bearer word. 24
   bytes → 32 characters, twice MIN_TOKEN; the same length user.mjs mints. */
function randomWord(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function register(request, env, now) {
  const day = dayKey(now);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!(await tick(env, `reg:${day}:${ip}`, envInt(env.REGISTER_IP_CAP, REGISTER_IP_CAP)))) {
    return json(429, { ok: false, reason: "cap", message: "Too many new installs from this address today." });
  }
  if (!(await tick(env, `reg:${day}`, envInt(env.REGISTER_DAILY_CAP, REGISTER_DAILY_CAP)))) {
    return json(429, { ok: false, reason: "cap", message: "No more new installs today." });
  }
  const token = randomWord(24);
  /* The id is its own random word, not a piece of the token: it rides in
     every log line for thirty days and the token must not. */
  const rec = { id: `app-${randomWord(6)}`, plan: "free", created: day, via: "register" };
  await env.USAGE.put(`user:${token}`, JSON.stringify(rec));
  await logUsage(env, day, now, { kind: "register", user: rec.id });
  return json(200, { ok: true, token });
}

/* `opts.model` and `opts.effort` are a route's own (the grammar answers run
   on a stronger model than the conversation routes; 2026-11-23). A model of
   the Opus 5.5 line thinks always and is steered by effort alone, and on a
   policy decline is re-run server-side on a fallback model, so its request
   carries `output_config.effort` and `fallbacks` and the routes on the
   shared model do not. */
const THINKING_MODELS = /^claude-(opus-5|sonnet-5|fable-5|haiku-5)/;
async function askModel(fetchFn, env, system, messages, maxTokens, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), UPSTREAM_TIMEOUT_MS);
  const model = opts.model || env.MODEL || "claude-haiku-4-5-20251001";
  const thinks = THINKING_MODELS.test(model);
  const headers = {
    "content-type": "application/json",
    "x-api-key": env.ANTHROPIC_API_KEY,
    "anthropic-version": API_VERSION,
  };
  if (thinks) headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
  const extra = thinks ? { output_config: { effort: opts.effort || "low" }, fallbacks: "default" } : {};
  try {
    const r = await fetchFn(API, {
      method: "POST",
      signal: ctl.signal,
      headers,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        ...extra,
        /* The system prompt is the same on every request of a route and is the
           larger half of the input, so it is marked cacheable: the model reads
           it once and reuses it for five minutes, which takes time off the front
           of every turn and cost off all of them. Below the provider's minimum
           length it simply does not cache — there is no error and nothing to
           handle. Sent as a block rather than a string only because that is
           where `cache_control` can be attached. */
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages,
      }),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body) return { error: `upstream ${r.status}`, status: r.status };
    const text = (body.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    return { text, usage: body.usage || {}, stop: body.stop_reason || null, model: body.model || model };
  } catch (e) {
    return { error: e.name === "AbortError" ? "upstream timeout" : `upstream ${e.message || e}` };
  } finally {
    clearTimeout(timer);
  }
}

/* The two routes differ in prompt, reply shape, cap and token budget — nothing
   else. `validate` gets the parsed JSON and returns { ok, value | errors }. */
const ROUTES = {
  "/v1/feedback": {
    kind: "feedback", counter: "count", cap: (env) => parseInt(env.DAILY_CAP, 10) || DEFAULT_CAP,
    maxTokens: 400, system: SYSTEM,
    check: (b) => typeof b.transcript === "string" && typeof b.target === "string" && b.target.trim()
      ? null : "transcript and target are required",
    message: (b) => userMessage(b),
    validate: (parsed) => validate(parsed),
    capMessage: (cap) => `Daily feedback limit of ${cap} reached; resets at 00:00 UTC.`,
  },
  "/v1/talk": {
    kind: "talk", counter: "talk", cap: (env) => parseInt(env.TALK_DAILY_CAP, 10) || DEFAULT_TALK_CAP,
    /* The reply alone: no grading, no marking. ~200 output tokens where the
       combined turn was ~700, and output tokens are the whole of the wait. */
    maxTokens: 500, system: SYSTEM_TALK,
    check: (b) => typeof b.scenario === "string" && b.scenario.trim() ? null : "scenario is required",
    message: (b) => talkMessage(b),
    validate: (parsed, b) => validateTalk(parsed, b.studied, b.level),
    capMessage: (cap) => `Daily conversation limit of ${cap} turns reached; resets at 00:00 UTC.`,
    /* Two variants of the same turn, same route, same counter.
       `hint: true` — one thing the learner could say next.
       `review: true` — the learner's own turn graded, which the app asks for at
       the same time as the reply rather than after it (talk.js). */
    variant: (b) => (b.hint ? {
      kind: "hint", maxTokens: 200, system: SYSTEM_HINT,
      message: (x) => hintMessage(x), validate: (parsed) => validateHint(parsed),
    } : b.review ? {
      kind: "review", maxTokens: 700, system: SYSTEM_REVIEW,
      message: (x) => reviewMessage(x), validate: (parsed) => validateReview(parsed),
    } : null),
  },
  /* Speak Russian, read it back in English (2026-09-22). It shares the feedback
     counter and cap rather than taking one of its own — one more budget to
     reason about buys nothing — and it is the cheapest route here: one short
     sentence in, one short sentence out. (POST /v1/task, the chapter task,
     stood above this until 2026-09-28, when the task left the app.) */
  "/v1/translate": {
    kind: "translate", counter: "count", cap: (env) => parseInt(env.DAILY_CAP, 10) || DEFAULT_CAP,
    maxTokens: 300, system: SYSTEM_TRANSLATE,
    check: (b) => (isRead(b) ? checkRead(b)
      : (typeof b.ru === "string" && b.ru.trim()) || (typeof b.en === "string" && b.en.trim())
        ? null : "ru or en is required"),
    message: (b) => translateMessage(b),
    validate: (parsed) => validateTranslate(parsed, "en"),
    capMessage: (cap) => `Daily limit of ${cap} reached; resets at 00:00 UTC.`,
    /* The other way round (2026-09-23): English in, Russian out, for the
       Russian speaker on the other side of the phone. Same counter. */
    /* A few lines of an article, each read into English (translate.js
       SYSTEM_READ, the news reader). Its own counter, `read`: one request,
       one unit, and never the Translate tool's allowance. */
    variant: (b) => (isRead(b) ? {
      kind: "read", system: SYSTEM_READ, maxTokens: 2600, validate: (parsed) => validateRead(parsed, b.lines.length),
    } : direction(b) === "en" ? {
      system: SYSTEM_TRANSLATE_EN, validate: (parsed) => validateTranslate(parsed, "ru"),
    } : null),
  },
  /* Why a wrong answer was wrong (2026-09-26, explain.js). The feedback
     counter again: a learner misses a dozen questions in a sitting, not a
     hundred, and the cap is a backstop, not a budget. */
  "/v1/explain": {
    kind: "explain", counter: "count", cap: (env) => parseInt(env.DAILY_CAP, 10) || DEFAULT_CAP,
    maxTokens: 250, system: SYSTEM_EXPLAIN,
    check: (b) => (typeof b.answer === "string" && b.answer.trim() && typeof b.ask === "string"
      ? null : "ask and answer are required"),
    message: (b) => explainMessage(b),
    validate: (parsed) => validateExplain(parsed),
    capMessage: (cap) => `Daily limit of ${cap} reached; resets at 00:00 UTC.`,
  },
  /* A question asked from any screen, about what is on it (2026-10-08,
     ask.js). An explanation the learner asked for, so the explanation's
     counter (core/plans.js COUNTER_OF). */
  "/v1/ask": {
    kind: "ask", counter: "count", cap: (env) => parseInt(env.DAILY_CAP, 10) || DEFAULT_CAP,
    /* A grammar answer has to be right (the owner, 2026-11-23: the old model
       told him «время» was «време», neuter in -е, and held to it when he
       pointed at the я). `ASK_MODEL` and `ASK_EFFORT` in wrangler.toml; the
       token budget covers the thinking as well as the answer. Retried fresh
       rather than as a conversation, since a thinking model's earlier turn
       would have to be replayed whole. */
    maxTokens: 3000, system: SYSTEM_ASK, freshRetry: true,
    model: (env) => env.ASK_MODEL || "claude-opus-5-5", effort: (env) => env.ASK_EFFORT || "low",
    check: (b) => checkAsk(b),
    message: (b) => askMessage(b),
    validate: (parsed) => validateAsk(parsed),
    capMessage: (cap) => `Daily limit of ${cap} reached; resets at 00:00 UTC.`,
    /* `mode: "app"` — the "?" asking how to use the app, answered from the
       guide the app sends. Same counter. */
    /* How to use the app is read off the guide the app sends, not reasoned
       about: the shared conversation model is enough for it. */
    variant: (b) => (b.mode === "app" ? { system: SYSTEM_APP, model: null, effort: null, maxTokens: 400, freshRetry: false } : null),
  },
  /* The free conversation with a tutor who is handed the learner's standing
     (tutor.js). It counts as talk: a turn of it is a turn of the tutor's time,
     whichever screen asked. */
  "/v1/tutor": {
    kind: "tutor", counter: "talk", cap: (env) => parseInt(env.TALK_DAILY_CAP, 10) || DEFAULT_TALK_CAP,
    /* On the ask route's model since 2026-11-24 (the owner: "you can let the
       tutor use smarter AI"): the «време» report was the tutor's. The budget
       covers the thinking as well as the turn, and a retry is sent fresh for
       the same reason as the ask's. */
    maxTokens: 3000, system: SYSTEM_TUTOR, freshRetry: true,
    model: (env) => env.TUTOR_MODEL || env.ASK_MODEL || "claude-opus-5-5",
    effort: (env) => env.TUTOR_EFFORT || env.ASK_EFFORT || "low",
    check: (b) => (typeof b.text === "string" && Array.isArray(b.history) ? null : "text and history are required"),
    message: (b) => tutorMessage(b),
    validate: (parsed) => validateTutor(parsed),
    capMessage: (cap) => `Daily conversation limit of ${cap} turns reached; resets at 00:00 UTC.`,
  },
};

const REPORT_CHARS = 4000;
// Testers report question by question now (2026-10-05), so a sitting can run
// to dozens; the cap is there for a stuck button, not for them.
const REPORTS_PER_DAY = 80;
// Recordings on a report: a few short clips, base64 AAC from the app.
const REPORT_CLIPS = 5;
const REPORT_CLIP_BYTES = 600 * 1024;
export const SEVERITIES = ["minor", "major", "critical"];
export const REPORT_KINDS = ["pronunciation", "translation", "grammar", "wording", "broken", "display", "other"];

export async function handle(request, env, deps = {}) {
  const fetchFn = deps.fetch || globalThis.fetch;
  const now = deps.now ? deps.now() : new Date();
  const url = new URL(request.url);

  let route = ROUTES[url.pathname];
  const special = url.pathname === "/v1/register" || url.pathname === "/v1/plan" || url.pathname === "/v1/report"
    || url.pathname === "/v1/sync/account";
  const synced = url.pathname === "/v1/sync" || url.pathname === "/v1/sync/devices" || url.pathname === "/v1/pair/claim";
  const paired = url.pathname === "/v1/pair/start" || url.pathname === "/v1/pair/wait";
  if (!route && !special && !synced && !paired) return json(404, { ok: false, reason: "not found" });
  if (request.method !== "POST") return json(405, { ok: false, reason: "method" });
  if (url.pathname === "/v1/register") return register(request, env, now);

  const auth = request.headers.get("authorization") || "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";

  /* ---- sync: the profile's own store (src/sync.js) ---- */
  if (paired) return pairing(url.pathname, request, env, now);
  if (synced) return syncRoute(url.pathname, request, given, env, now);

  const user = await identify(given, env);
  if (!user) return json(401, { ok: false, reason: "unauthorised" });
  if (url.pathname === "/v1/sync/account") return openAccount(request, user, env, now);
  /* What this install may do today and what it has done: the plan's caps and
     today's counters, read and never ticked, and no model call. The app
     shows it in Settings (2026-09-29). */
  if (url.pathname === "/v1/plan") {
    /* **Choosing a plan yourself, during the beta only** (the owner,
       2026-10-01: "a toggle for premium/non premium so I can get the AI
       unlocked"). `{ set }` rewrites this install's own record, and only while
       BETA_SELF_PLAN is "true" — a switch to turn off before Premium is sold
       (docs/BETA.md, Phase E). The owner's secret and hand-made tokens are
       outside it: their plan was set for them. GLOBAL_DAILY_CAP still bounds
       what every install together can spend, whatever each one chose. */
    const selfServe = env.BETA_SELF_PLAN === "true" && env.BETA_PREMIUM !== "true" && !!user.rec;
    let body = null;
    try { body = await request.json(); } catch (e) { body = null; }
    let current = user;
    if (body && body.set !== undefined) {
      if (!selfServe) return json(403, { ok: false, reason: "plan is not self-service" });
      if (!PLANS[body.set]) return json(400, { ok: false, reason: "no such plan" });
      const rec = { ...user.rec, plan: body.set };
      await env.USAGE.put(`user:${user.token}`, JSON.stringify(rec));
      current = { ...user, plan: body.set, caps: capsFor(body.set), rec };
    }
    const day = dayKey(now);
    const used = {};
    for (const counter of Object.keys(PLANS.free)) {
      used[counter] = parseInt(await env.USAGE.get(`${counter}:${day}:${user.id}`), 10) || 0;
    }
    return json(200, { ok: true, plan: current.plan, caps: current.caps, used, selfServe });
  }
  /* A tester's feedback, straight to the owner (2026-10-03: "I just need a way
     for them to submit feedback"). Stored in KV under `report:<time>:<user>`
     with what the app attaches (build, place in the course, counts), read
     with backend/tools/reports.mjs. No model call; `REPORTS_PER_DAY` an
     install, so a stuck button cannot fill the namespace. */
  if (url.pathname === "/v1/report") {
    let body = null;
    try { body = await request.json(); } catch (e) { body = null; }
    /* Since 2026-10-05 a report may also carry a severity, a kind, what it
       should be instead, what the tester was looking at, and recordings ("if
       it's a pronunciation thing, they can record the better pronunciation").
       Each clip is its own KV value (`report-clip:<report key>:<n>`), so a
       listing of reports stays small. */
    const str = (v, n = REPORT_CHARS) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const text = body ? str(body.text) : "";
    const fix = body ? str(body.fix) : "";
    const clips = body && Array.isArray(body.clips)
      ? body.clips.filter((c) => typeof c === "string" && c.length && c.length <= REPORT_CLIP_BYTES * 4 / 3 + 4)
        .slice(0, REPORT_CLIPS) : [];
    if (!text && !fix && !clips.length) return json(400, { ok: false, reason: "no text" });
    const severity = body && SEVERITIES.includes(body.severity) ? body.severity : null;
    const kind = body && REPORT_KINDS.includes(body.kind) ? body.kind : null;
    const day = dayKey(now);
    const key = `reports:${day}:${user.id}`;
    const n = parseInt(await env.USAGE.get(key), 10) || 0;
    if (n >= REPORTS_PER_DAY) return json(429, { ok: false, reason: "too many reports today" });
    await env.USAGE.put(key, String(n + 1), { expirationTtl: 2 * 86400 });
    let facts = body.facts && typeof body.facts === "object" ? body.facts : {};
    if (JSON.stringify(facts).length > REPORT_CHARS) facts = { dropped: "too large" };
    let about = body.about && typeof body.about === "object" ? body.about : null;
    if (about && JSON.stringify(about).length > REPORT_CHARS) about = { dropped: "too large" };
    const id = `report:${now.toISOString()}:${user.id}`;
    for (let k = 0; k < clips.length; k++) await env.USAGE.put(`report-clip:${id}:${k}`, clips[k]);
    await env.USAGE.put(id, JSON.stringify({
      at: now.toISOString(), user: user.id, severity, kind, text, fix, about, clips: clips.length, facts }));
    return json(200, { ok: true });
  }

  if (!env.ANTHROPIC_API_KEY) return json(503, { ok: false, reason: "no upstream key" });

  let body;
  try { body = await request.json(); } catch (e) { body = null; }
  const problem = body && typeof body === "object" ? route.check(body) : "a JSON body is required";
  if (problem) return json(400, { ok: false, reason: problem });
  if (route.variant) route = { ...route, ...(route.variant(body) || {}) };

  // Cost guard: one counter per route per user per UTC day, and over every
  // user but the owner one more — the ceiling on what strangers can spend.
  // The user's own cap is checked first so a learner past it never consumes
  // the shared allowance.
  /* `||` here read a cap of **0** as "not set" and handed out the default,
     so the one way to say "this token may do nothing" quietly said the
     opposite (found 2026-09-26 by the test for stale caps). A number is a
     number, including zero. */
  /* The counter a route spends is the plan's (core/plans.js COUNTER_OF): a
     Talk turn, a hint and a tutor turn are all conversation. */
  const counter = COUNTER_OF[route.kind] || route.kind;
  const own = user.caps ? user.caps[counter] : undefined;
  const cap = Number.isFinite(own) ? own : route.cap(env);
  const day = dayKey(now);
  const userKey = `${counter}:${day}:${user.id}`;
  if (!(await tick(env, userKey, cap))) {
    /* On a plan, the refusal says which plan and how much it allows, so the
       app can say it plainly and offer what comes next. */
    const onPlan = user.plan === "free" || user.plan === "premium";
    return json(429, { ok: false, reason: "cap", plan: user.plan, counter, cap, resetsAt: resetsAt(now),
                       message: onPlan
                         ? `${PLAN_NAMES[user.plan]} plan: ${cap} a day. Resets at 00:00 UTC.`
                         : route.capMessage(cap) });
  }
  const allKey = `all:${day}`;
  const counted = user.id !== "owner";
  if (counted && !(await tick(env, allKey, envInt(env.GLOBAL_DAILY_CAP, DEFAULT_GLOBAL_CAP)))) {
    await untick(env, userKey);
    return json(429, { ok: false, reason: "cap", resetsAt: resetsAt(now),
                       message: "The tutor has had a busy day; resets at 00:00 UTC." });
  }

  const first = route.message(body);
  const messages = [{ role: "user", content: first }];
  const modelOpts = { model: route.model ? route.model(env) : null, effort: route.effort ? route.effort(env) : null };
  let tokensIn = 0, tokensOut = 0, result = null, lastErrors = null, answeredBy = null;
  /* Three tries, not two (2026-09-24). A conversational turn came back
     "malformed" often enough for the owner to see it: the reply's tokens not
     matching the reply word for word, mostly. A nudge fixes it more often than
     not, and a third try costs a fraction of a cent against a dead turn. */
  for (let attempt = 0; attempt < 3 && !result; attempt++) {
    const reply = await askModel(fetchFn, env, route.system, messages, route.maxTokens, modelOpts);
    if (reply.error) {
      await logUsage(env, day, now, { kind: route.kind, user: user.id, error: reply.error, attempt });
      // Nothing reached the learner. The global unit comes back too when no
      // attempt was billed; after a billed attempt it stays, since it bounds spend.
      await untick(env, userKey);
      if (counted && attempt === 0) await untick(env, allKey);
      return json(502, { ok: false, reason: "upstream", detail: reply.error });
    }
    tokensIn += reply.usage.input_tokens || 0;
    tokensOut += reply.usage.output_tokens || 0;
    answeredBy = reply.model || answeredBy;
    const parsed = extractJson(reply.text);
    // A reply cut at the token limit is a length problem, and the nudge should
    // say so; it must not be filed under "no JSON" where it looks like a format slip.
    const v = reply.stop === "refusal" ? { ok: false, errors: ["declined"] }
      : reply.stop === "max_tokens"
      ? { ok: false, errors: [`reply cut off at ${route.maxTokens} tokens; answer more briefly`] }
      : parsed ? route.validate(parsed, body) : { ok: false, errors: ["no JSON object in reply"] };
    if (v.ok) result = v.value;
    else {
      lastErrors = v.errors;
      const nudge = RETRY_NUDGE + " Problems: " + v.errors.slice(0, 4).join("; ");
      if (route.freshRetry) messages.splice(0, messages.length, { role: "user", content: first + "\n\n" + nudge });
      else {
        messages.push({ role: "assistant", content: reply.text || "" });
        messages.push({ role: "user", content: nudge });
      }
    }
  }

  await logUsage(env, day, now, { kind: route.kind, user: user.id, in: tokensIn, out: tokensOut,
                                  model: answeredBy || modelOpts.model || env.MODEL, parsed: !!result });
  // The model was billed for this, so the global unit stays; the learner's comes back.
  if (!result) { await untick(env, userKey); return json(200, { ok: false, reason: "parse", errors: lastErrors }); }
  return json(200, { ok: true, ...result });
}

/* ---------------------------------------------------------------- sync */

const readBody = async (request) => { try { return (await request.json()) || {}; } catch (e) { return {}; } };

/* An install opens an account for one profile: a fresh object, a first device
   (the phone) with its secret, and the token the phone keeps. Counted per
   install per day, so a looping client cannot mint objects without end. */
async function openAccount(request, user, env, now) {
  if (!env.SYNC) return json(503, { ok: false, reason: "sync is not configured" });
  const day = dayKey(now);
  if (!(await tick(env, `syncacct:${day}:${user.id}`, envInt(env.SYNC_ACCOUNTS_CAP, SYNC_ACCOUNTS_CAP)))) {
    return json(429, { ok: false, reason: "cap", message: "No more new sync accounts today." });
  }
  const body = await readBody(request);
  const account = `a-${randomWord(9)}`;
  const r = await callDO(env.SYNC, account, { op: "create", name: body.name || "Phone", now: now.getTime() });
  if (!r.data.ok) return json(502, { ok: false, reason: r.data.reason || "create failed" });
  await logUsage(env, day, now, { kind: "sync-account", user: user.id, account });
  return json(200, { ok: true, account, device: r.data.device, token: makeToken(account, r.data.secret) });
}

/* The device routes: a bearer that is a device token, routed to its account's
   object, which checks the secret. */
async function syncRoute(path, request, given, env, now) {
  if (!env.SYNC) return json(503, { ok: false, reason: "sync is not configured" });
  const tok = parseToken(given);
  if (!tok) return json(401, { ok: false, reason: "unauthorised" });
  const body = await readBody(request);
  const ms = now.getTime();
  if (path === "/v1/sync") {
    const r = await callDO(env.SYNC, tok.account, { op: "sync", secret: tok.secret, now: ms,
      protocol: body.protocol, cursor: body.cursor, ops: body.ops });
    return json(r.status, r.data);
  }
  if (path === "/v1/sync/devices") {
    if (typeof body.add === "string") {
      const r = await callDO(env.SYNC, tok.account, { op: "addDevice", secret: tok.secret, now: ms, name: body.add });
      if (!r.data.ok) return json(r.status, r.data);
      return json(200, { ok: true, device: r.data.device, token: makeToken(tok.account, r.data.secret) });
    }
    if (typeof body.revoke === "string") {
      const r = await callDO(env.SYNC, tok.account, { op: "revoke", secret: tok.secret, now: ms, device: body.revoke });
      return json(r.status, r.data);
    }
    const r = await callDO(env.SYNC, tok.account, { op: "devices", secret: tok.secret, now: ms });
    return json(r.status, r.data);
  }
  /* /v1/pair/claim: the phone, holding a device token, claims the code the
     computer is showing — a new device of this account, whose token is left
     for the computer to collect. */
  if (!isPairCode(body.code)) return json(400, { ok: false, reason: "code" });
  const made = await callDO(env.SYNC, tok.account, { op: "addDevice", secret: tok.secret, now: ms,
    name: body.name || "Computer" });
  if (!made.data.ok) return json(made.status, made.data);
  const token = makeToken(tok.account, made.data.secret);
  const r = await callDO(env.PAIR, "pairings", { op: "claim", code: String(body.code).trim(), token, now: ms });
  if (!r.data.ok) {
    // The code was gone: the device just made must not stay admitted.
    await callDO(env.SYNC, tok.account, { op: "revoke", secret: tok.secret, now: ms, device: made.data.device });
    return json(r.status, r.data);
  }
  return json(200, { ok: true });
}

/* The computer's half of pairing, with no token to show: ask for a code,
   then wait on it. Counted per address so a stranger cannot fill the table. */
async function pairing(path, request, env, now) {
  if (!env.PAIR) return json(503, { ok: false, reason: "sync is not configured" });
  const body = await readBody(request);
  const ms = now.getTime();
  if (path === "/v1/pair/start") {
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    if (!(await tick(env, `pair:${dayKey(now)}:${ip}`, envInt(env.PAIR_IP_CAP, PAIR_IP_CAP)))) {
      return json(429, { ok: false, reason: "cap", message: "Too many pairing codes from this address today." });
    }
    const r = await callDO(env.PAIR, "pairings", { op: "start", now: ms });
    return json(r.status, r.data);
  }
  const r = await callDO(env.PAIR, "pairings", { op: "wait", code: body.code, secret: body.secret, now: ms });
  return json(r.status, r.data);
}

/* Per-request line plus a running daily total per route, so cost per request can
   be read off KV without a dashboard. */
async function logUsage(env, day, now, entry) {
  const line = { ts: now.toISOString(), ...entry };
  await env.USAGE.put(`log:${day}:${now.getTime()}`, JSON.stringify(line),
                      { expirationTtl: DAY_TTL * 15 });
  if (typeof entry.in === "number") {
    const key = `tokens:${day}:${entry.kind}`;
    const cur = JSON.parse((await env.USAGE.get(key)) || "{\"in\":0,\"out\":0,\"n\":0}");
    cur.in += entry.in; cur.out += entry.out; cur.n += 1;
    await env.USAGE.put(key, JSON.stringify(cur), { expirationTtl: DAY_TTL * 15 });
  }
}

export default {
  fetch: (request, env) => handle(request, env),
};
