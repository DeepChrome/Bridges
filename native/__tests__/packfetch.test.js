/* The audio packs' own fetch (src/audiopacks.js), where audiopacks.test.js
 * hands the download in. Three faults, each of which left a learner on the
 * device voice or with a stuttering lesson and none of which threw:
 *
 *   - a download cut off leaves its part of a file in the cache, and the file
 *     system refuses to download onto an existing file, so every retry failed;
 *   - two callers could both start working the queue, fetching side by side;
 *   - a pack's hundreds of files were written in one synchronous run.
 */
import { File } from "expo-file-system";
import { ensurePacks, installPack, resetPacks, packState, setPackDeps, WRITE_BATCH } from "../src/audiopacks";
import { PACKS } from "../src/wordaudio";

const first = PACKS[0];
const part = `file:///cache/audio-packs/${first.id}.zip`;
const zipOf = (n) => Object.fromEntries(Array.from({ length: n }, (_, k) => [`clip${k}.mp3`, new Uint8Array([1, 2, 3])]));

/* The platform's rule, which the shared mock does not model: a destination
   that holds a file is refused unless the call says it may be overwritten,
   and a download that dies leaves what it had written. */
let dies = false;
let spy;
beforeEach(() => {
  resetPacks(); global.__fs.files.clear(); global.__fs.dirs.clear(); dies = false;
  spy = jest.spyOn(File, "downloadFileAsync").mockImplementation(async (url, dest, options) => {
    const f = new File(dest, url.split("/").pop());
    if (f.exists && !(options && options.idempotent)) throw new Error("DestinationAlreadyExists");
    global.__fs.files.set(f.uri, 10);
    if (dies) throw new Error("connection lost");
    return f;
  });
});
afterEach(() => { spy.mockRestore(); });

it("fetches over the part of a file an interrupted download left behind", async () => {
  global.__fs.dirs.add("file:///cache/audio-packs");
  global.__fs.files.set(part, 10);
  expect(await installPack(first.id, { unzip: () => zipOf(2) })).toBe(true);
  expect(packState().installed).toEqual([first.id]);
  expect(global.__fs.files.has(part)).toBe(false);             // read, then deleted
});

it("a download that dies takes its part of a file with it, and the next try goes through", async () => {
  dies = true;
  expect(await installPack(first.id, { unzip: () => zipOf(2) })).toBe(false);
  expect(global.__fs.files.has(part)).toBe(false);
  dies = false;
  expect(await installPack(first.id, { unzip: () => zipOf(2) })).toBe(true);
});

it("works the queue one pack at a time, however many callers ask at once", async () => {
  let open = 0, most = 0;
  const fetched = [];
  setPackDeps({
    download: async (url) => {
      open++; most = Math.max(most, open); fetched.push(url);
      await new Promise((res) => setTimeout(res, 0));
      open--;
      return new Uint8Array(1);
    },
    unzip: () => zipOf(1),
  });
  await Promise.all([ensurePacks(PACKS.length), ensurePacks(PACKS.length)]);
  // The second caller returns at once; let the one drain finish.
  for (let k = 0; k < PACKS.length * 3 && packState().installed.length < PACKS.length; k++) {
    await new Promise((res) => setTimeout(res, 5));
  }
  expect(most).toBe(1);
  expect(fetched).toHaveLength(PACKS.length);                  // each once
  expect(packState().installed).toHaveLength(PACKS.length);
});

it("lets the event loop run between batches of files while unpacking", async () => {
  let ran = false;
  setTimeout(() => { ran = true; }, 0);
  // Nothing in the download waits on a timer: only the unpacking can yield.
  await installPack(first.id, { download: async () => new Uint8Array(1), unzip: () => zipOf(WRITE_BATCH * 3) });
  expect(ran).toBe(true);
  expect(global.__fs.files.has(`file:///documents/audio/${first.id}/.ok`)).toBe(true);
});
