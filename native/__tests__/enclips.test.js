/* Drive mode's English, bought (2026-12-02).
 *
 * The owner: *"It sounds really robotic like typical Google translate text to
 * speech"* — the drive's every English prompt was the phone's own voice. The
 * English the course's drives speak is bought now (tools/build_en_audio.mjs,
 * ElevenLabs's Matilda) and `speakLine(text, { lang: "en" })` plays the clip
 * where there is one. Held here: a text with a clip opens a player and does not
 * reach the phone's voice; a text without one still does.
 */
import { speakLine, probeVoices } from "../src/audio";
import { EN_CLIPS } from "../src/wordaudio";

beforeEach(async () => {
  jest.clearAllMocks();
  global.__players = [];
  global.__spoke = [];
  await probeVoices();
});

// A clip that ships in the app (chapters 1 and 2 are bundled, not packed).
const BUNDLED = Object.keys(EN_CLIPS).find((t) => !Array.isArray(EN_CLIPS[t]));

test("the drive's English plays its bought clip, not the phone's voice", async () => {
  expect(Object.keys(EN_CLIPS).length).toBeGreaterThan(500);
  expect(BUNDLED).toBeTruthy();
  await speakLine(BUNDLED, { lang: "en" });
  expect(global.__players.length).toBe(1);
  expect(global.__spoke).toEqual([]);
});

test("English with no clip is still read by the phone", async () => {
  const done = speakLine("A sentence nobody bought", { lang: "en" });
  expect(global.__players.length).toBe(0);
  expect(global.__spoke.length).toBe(1);
  await done.catch(() => {});
});
