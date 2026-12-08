/* Stubs for the native modules a test environment has no business running.
 *
 * Each one is replaced by the smallest thing that keeps the screen honest: storage
 * that really stores, audio that records what it was asked to play, a WebView that
 * renders as a plain view. Nothing here fakes app behaviour — only the platform. */

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"));

/* The database: one in-memory store per profile — the repository contract
   (core/repo.js) without SQLite, which sqlite.test.js covers on Node's own
   engine. `global.__db.saved(id)` reads a profile back the way the next boot
   would see it; `global.__db.log(id)` is its review log. */
jest.mock("./src/db", () => {
  const { memoryRepo, merge } = require("@core/repo");
  const repos = new Map();
  const repoOf = (id) => {
    if (!repos.has(id)) repos.set(id, memoryRepo());
    return repos.get(id);
  };
  global.__db = {
    repos,
    saved: async (id) => {
      const rows = await repoOf(id).load();
      return rows ? merge(rows) : null;
    },
    log: async (id) => repoOf(id).readLog(),
  };
  return { openRepo: async (id) => ({ repo: repoOf(id), recovered: null }) };
});

/* Clearing the platform clears all of it: the suites start a test with
   `AsyncStorage.clear()`, and the database and the store's memory of what it
   last wrote have to go with the rows or one test's profile leaks into the
   next. */
{
  const AS = require("@react-native-async-storage/async-storage");
  const clear = AS.clear;
  AS.clear = jest.fn(async (...args) => {
    global.__db.repos.clear();
    require("./src/store").resetStore();
    return clear(...args);
  });
}

/* Playback is asserted by what it was asked to play, not by any sound. Recorded on
   globals rather than exports: an `export` here would make this file an ES module,
   which changes how Babel hoists the jest.mock calls above it. */
/* A player finishes on the tick after play() unless a test holds it: set
   global.__audioHold = true and later call global.__audioFinish() to end every
   playback started meanwhile — that is how "the next question waits for the
   recording" is exercised. */
jest.mock("expo-audio", () => ({
  createAudioPlayer: (src) => {
    global.__played = global.__played || [];
    /* A stream is identified by its uri; a bundled asset — a cue, or a scenario
       track — arrives as whatever Metro resolved the require to, so it is
       recorded under one name. Always a string: callers match on the path. */
    global.__played.push(src && src.uri ? src.uri : "asset");
    const listeners = [];
    const finish = () => listeners.forEach((fn) => fn({ didJustFinish: true, playing: false }));
    global.__audioPending = global.__audioPending || [];
    // A test makes the most recent stream fail the way a 404 or a dropped
    // connection does: an error status after play() started.
    global.__audioError = () => listeners.forEach((fn) => fn({ error: "failed", playing: false }));
    /* Every player made is kept in `global.__players` so a test can assert it
       was released. A paused-but-allocated player holds the Android audio
       session and silences whatever plays next, which is a bug that leaves no
       trace in the render tree — the only way to catch it is to watch the
       lifecycle. */
    const p = {
      uri: src && src.uri,
      /* A scenario track is one file played over a known timeline, so the code
         asks the player where it is and tells it where to go (audio.js
         playTrack). Seconds, as expo-audio reports them. */
      currentTime: 0,
      seekTo: jest.fn(async (sec) => { p.currentTime = sec; }),
      setPlaybackRate: jest.fn(),
      /* `sounding` models the platform rather than the API: `remove()` releases
         the app's handle and does NOT reliably silence what is already coming
         out of the speaker, so only `pause()` clears this. A mock where remove
         implied silence is what let "pause, and it keeps playing" ship — the
         test could not tell the two apart. Read it through `global.__sounding`. */
      sounding: false,
      play: jest.fn(() => {
        p.sounding = true;
        listeners.forEach((fn) => fn({ playing: true }));
        // A looping player (drive mode's carrier) never finishes.
        if (p.loop) return;
        if (global.__audioHold) global.__audioPending.push(finish);
        else if (!global.__audioNeverFinish) setTimeout(finish, 0);
      }),
      pause: jest.fn(() => { p.sounding = false; }),
      // Deliberately does not clear `sounding` — see above.
      remove: jest.fn(() => { p.removed = true; }),
      /* `remove()` does not free the native player in expo-audio 57; only
         SharedObject's `release()` does, and a player never released holds a
         decoder until the phone runs out of them (audio.js release). */
      release: jest.fn(() => { p.freed = true; }),
      addListener: (name, fn) => { listeners.push(fn); return { remove: () => {} }; },
      // A status from the platform, as the lock screen's buttons send one.
      __emit: (s) => listeners.forEach((fn) => fn(s)),
    };
    // A finished track is not still sounding.
    listeners.push((s) => { if (s && s.didJustFinish) p.sounding = false; });
    global.__players = global.__players || [];
    global.__players.push(p);
    return p;
  },
  setAudioModeAsync: jest.fn(async () => {}),
  /* The report's recordings (recorder.js): a recorder whose clip is a file
     name, and a microphone that is allowed unless a test says otherwise. */
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: global.__micGranted !== false })),
  useAudioRecorder: () => {
    const r = {
      isRecording: false, uri: null,
      prepareToRecordAsync: jest.fn(async () => {}),
      record: jest.fn(() => { r.isRecording = true; }),
      stop: jest.fn(async () => { r.isRecording = false; r.uri = `file:///clip-${Date.now()}.m4a`; }),
    };
    return require("react").useRef(r).current;
  },
}));
/* What is audible right now: every player that was played and has not been
   paused. The assertion a person would make by listening. */
global.__sounding = () => (global.__players || []).filter((p) => p.sounding);
global.__audioFinish = () => {
  const p = global.__audioPending || [];
  global.__audioPending = [];
  p.forEach((f) => f());
};

/* A device with a Russian voice, by default. `global.__voices` lets a test take it
   away — the case that matters, since without one the platform substitutes another
   language rather than failing. */
/* An utterance finishes on the tick after speak() unless a test holds it
   (global.__speechHold, released by global.__speechFinish()), and stop() ends
   whatever is outstanding. Without this, anything that awaits the end of a
   spoken line — a scenario running a conversation turn by turn — never gets
   its second line, which looks like a hang rather than a missing stub. */
jest.mock("expo-speech", () => {
  const pending = [];
  const settle = (opts, how) => {
    const fn = opts && opts[how];
    if (fn) fn();
  };
  global.__speechFinish = () => {
    while (pending.length) settle(pending.shift(), "onDone");
  };
  return {
    speak: (text, opts) => {
      global.__spoke = global.__spoke || [];
      global.__spoke.push(text);
      global.__spokeOpts = global.__spokeOpts || [];
      global.__spokeOpts.push(opts);
      if (global.__speechHold) { pending.push(opts); return; }
      setTimeout(() => settle(opts, "onDone"), 0);
    },
    stop: jest.fn(() => {
      while (pending.length) settle(pending.pop(), "onStopped");
    }),
    getAvailableVoicesAsync: jest.fn(async () =>
      global.__voices !== undefined ? global.__voices : [
        { identifier: "ru-RU-x-ruf-local", name: "Russian", quality: "Default", language: "ru-RU" },
        { identifier: "ru-RU-x-rum-local", name: "Russian 2", quality: "Default", language: "ru-RU" },
        { identifier: "en-US-x-sfg-local", name: "English", quality: "Default", language: "en-US" },
      ]),
  };
});

/* Speech recognition: the native module is replaced by one that records what it was
   asked to do and lets a test deliver a result. A test calls
   global.__stt.emit("result", { results: [{ transcript, confidence }], isFinal: true })
   to stand in for the recogniser; `calls` holds every start() options object. */
jest.mock("expo-speech-recognition", () => {
  const React = require("react");
  const listeners = {};
  const stt = {
    calls: [],
    emit: (name, payload) => (listeners[name] || []).forEach((h) => h(payload)),
    reset: () => {
      stt.calls.length = 0; stt.slowStart = false;
      // What the on-device recogniser holds (speech.js modelStatus); a test
      // about a missing model sets this before it starts.
      stt.locales = { locales: ["ru-RU", "en-US"], installedLocales: ["ru-RU", "en-US"] };
      for (const k in listeners) delete listeners[k];
    },
  };
  stt.reset();
  global.__stt = stt;
  return {
    ExpoSpeechRecognitionModule: {
      // The device reports "start" and then "audiostart" once it can hear; the
      // microphone is drawn as open only on the second (speech.js `ready`).
      start: (opts) => {
        stt.calls.push(opts); stt.emit("start", {});
        if (!stt.slowStart) stt.emit("audiostart", {});   // a test may hold it back
      },
      // stop() does not emit "end" here: on the device the final result arrives
      // first and "end" after it, so a test emits them in that order itself.
      stop: jest.fn(),
      abort: jest.fn(() => stt.emit("end", {})),
      requestPermissionsAsync: jest.fn(async () => ({ granted: true, status: "granted" })),
      getPermissionsAsync: jest.fn(async () => ({ granted: true, status: "granted" })),
      isRecognitionAvailable: jest.fn(() => true),
      supportsOnDeviceRecognition: jest.fn(() => true),
      getSupportedLocales: jest.fn(async () => stt.locales),
      androidTriggerOfflineModelDownload: jest.fn(async () => ({ status: "opened_dialog" })),
    },
    useSpeechRecognitionEvent: (name, handler) => {
      React.useEffect(() => {
        (listeners[name] = listeners[name] || []).push(handler);
        return () => { listeners[name] = (listeners[name] || []).filter((h) => h !== handler); };
      }, [name, handler]);
    },
  };
});

jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { WebView: (props) => React.createElement(View, { testID: "webview", ...props }) };
});

/* The vibration motor. Recorded rather than stubbed: a buzz leaves no trace in
   the render tree, so `global.__buzz` is the only way a test can ask whether
   the app answered an answer — and whether it stayed quiet when it should.
   Each entry is "impact:Light", "notification:Success" and so on. */
global.__buzz = [];
jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "Light", Medium: "Medium", Heavy: "Heavy" },
  NotificationFeedbackType: { Success: "Success", Warning: "Warning", Error: "Error" },
  impactAsync: jest.fn(async (s) => { global.__buzz.push(`impact:${s}`); }),
  notificationAsync: jest.fn(async (s) => { global.__buzz.push(`notification:${s}`); }),
}));

/* A scheduled notification leaves nothing in the render tree either — the same
   blind spot the audio session and the vibration motor had (§30h′, §30ab), and
   fixed the same way. `global.__scheduled` is what a test should assert: the
   silences matter more than the sends here, because the defect this feature can
   most easily have is reminding somebody who has already studied.
   `__notifyGranted` lets a test refuse permission. */
global.__scheduled = [];
global.__notifyGranted = true;
jest.mock("expo-notifications", () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily" },
  getPermissionsAsync: jest.fn(async () => ({ granted: global.__notifyGranted })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: global.__notifyGranted })),
  setNotificationChannelAsync: jest.fn(async () => {}),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => { global.__scheduled = []; }),
  scheduleNotificationAsync: jest.fn(async (r) => { global.__scheduled.push(r); }),
}));

/* The form recordings (ROADMAP 13.42): 9,579 asset requires, and jest reads
   every one of those files for its cache key the first time the table loads —
   seconds, which a suite that merely opens an entry would spend inside its own
   timeout. Nothing here has a form clip unless a test says so (form.test.js
   mocks its own); formaudio.test.js checks the real generated table. */
jest.mock("./src/formaudio", () => ({ FORM_CLIPS: {}, formClip: () => null }));

/* The chapters' audio packs count as installed (src/packs.js): a clip past
   chapter 2 is `[pack, name]` in the generated table and resolves only through
   whoever owns the packs — on the phone src/audiopacks.js, once fetched. The
   suites assume the steady state, every recording present; audiopacks.test.js
   imports the real resolver over this one and drives the fetching itself. */
require("./src/packs").setPackResolver((pack, name) => ({ uri: `pack://${pack.id}/${name}.mp3` }));

/* The suites seed profiles on the *current* curriculum without its stamp, so
   the once-per-curriculum reconcile (data.js, Phase 14 V7) would re-derive
   their lesson progress from their cards and undo what each test set up. It
   is off here; recut.test.js drives the real one through jest.requireActual. */
jest.mock("./src/data", () => ({ ...jest.requireActual("./src/data"), reconcileCurriculum: (st) => st }));

/* The Anki import/export modules: files, the picker, SQLite and the share sheet
   are all injected by anki.js, so the packages only need to load. */
jest.mock("expo-sqlite", () => ({ deserializeDatabaseAsync: jest.fn(), openDatabaseAsync: jest.fn() }));
/* A maximised video turns the screen (Misc.js Video). The lock asked for is
   kept on `global.__orientation` so a test can see the way back was taken. */
jest.mock("expo-screen-orientation", () => ({
  OrientationLock: { PORTRAIT_UP: "portrait", LANDSCAPE: "landscape", ALL: "any" },
  lockAsync: jest.fn(async (o) => { global.__orientation = o; }),
  // Android's own constant: 4 is SCREEN_ORIENTATION_SENSOR, free to turn.
  lockPlatformAsync: jest.fn(async (o) => {
    global.__orientation = o && o.screenOrientationConstantAndroid === 4 ? "any" : o;
  }),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ shareAsync: jest.fn(), isAvailableAsync: jest.fn(async () => true) }));
/* The installed package's version, as expo-application reads it off the
   phone (src/update.js). Null by default — a development build, which the
   update check stays silent for — and a test sets global.__build to stand
   for a stamped one. */
global.__build = { code: null, name: null };
jest.mock("expo-application", () => ({
  get nativeBuildVersion() { return global.__build.code == null ? null : String(global.__build.code); },
  get nativeApplicationVersion() { return global.__build.name; },
}));
/* The media-key bridge (modules/ya-remote): which screen holds the session
   and with what, and `__remote.press(key)` for a headset's button. A press
   leaves nothing in the render tree but what the handler did. */
/* `keeping`: the background-play service's title while it is held, else
   null. `overLock`: whether the window asks to show over the lock screen;
   `locked` is what isLocked answers, and `lock(on)` plays the screen going
   off or the phone being unlocked. */
global.__remote = { started: null, playing: null, title: null, stopped: 0, listeners: [],
  keeping: null, overLock: false, locked: false, lockListeners: [],
  press(key) { for (const fn of global.__remote.listeners) fn(key); },
  lock(on) { global.__remote.locked = on; for (const fn of global.__remote.lockListeners) fn(on); } };
jest.mock("./modules/ya-remote", () => ({
  available: true,
  start: jest.fn((title, playing) => { global.__remote.started = title; global.__remote.title = title; global.__remote.playing = playing; }),
  setPlaying: jest.fn((on) => { global.__remote.playing = on; }),
  setTitle: jest.fn((t) => { global.__remote.title = t; }),
  stop: jest.fn(() => { global.__remote.stopped++; global.__remote.started = null; }),
  onKey: jest.fn((fn) => { global.__remote.listeners.push(fn); return () => {}; }),
  keepPlaying: jest.fn((on, title) => { global.__remote.keeping = on ? title : null; }),
  showWhenLocked: jest.fn((on) => { global.__remote.overLock = !!on; }),
  keepScreenOn: jest.fn((on) => { global.__remote.awake = !!on; }),
  isLocked: jest.fn(() => global.__remote.locked),
  onLockChange: jest.fn((fn) => {
    global.__remote.lockListeners.push(fn);
    return () => { global.__remote.lockListeners = global.__remote.lockListeners.filter((f) => f !== fn); };
  }),
}));
/* The clipboard: what was last copied, for a test to read back. */
global.__clipboard = null;
jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(async (s) => { global.__clipboard = s; return true; }),
  getStringAsync: jest.fn(async () => global.__clipboard || ""),
}));
/* A file system in memory, enough for the audio cache: directories that list,
   files that exist, download and delete. global.__fs is the store; a test seeds
   it or reads it back. File.downloadFileAsync records the URL on __downloads. */
jest.mock("expo-file-system", () => {
  const fs = { dirs: new Set(), files: new Map() };   // uri -> size
  global.__fs = fs;
  global.__downloads = [];
  const join = (...parts) => parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/").replace(/([^:/])\/{2,}/g, "$1/");
  class Directory {
    constructor(...uris) { this.uri = join(...uris); }
    get name() { return this.uri.split("/").pop(); }
    get exists() { return fs.dirs.has(this.uri); }
    create() { fs.dirs.add(this.uri); }
    /* The entries one level down: files, and the directories made with
       `create` (the audio packs, each a directory of clips). */
    list() {
      const prefix = this.uri + "/";
      const files = [...fs.files.keys()].filter((u) => u.startsWith(prefix) && !u.slice(prefix.length).includes("/"))
        .map((u) => new File(u));
      const dirs = [...fs.dirs].filter((u) => u.startsWith(prefix) && !u.slice(prefix.length).includes("/"))
        .map((u) => new Directory(u));
      return dirs.concat(files);
    }
    delete() {
      for (const u of [...fs.files.keys()]) if (u.startsWith(this.uri + "/")) fs.files.delete(u);
      for (const u of [...fs.dirs]) if (u === this.uri || u.startsWith(this.uri + "/")) fs.dirs.delete(u);
    }
  }
  class File {
    constructor(...uris) { this.uri = join(...uris); }
    get name() { return this.uri.split("/").pop(); }
    get exists() { return fs.files.has(this.uri); }
    get size() { return fs.files.get(this.uri) || 0; }
    create() { fs.files.set(this.uri, 0); }
    delete() { fs.files.delete(this.uri); }
    write(bytes) { fs.files.set(this.uri, bytes.length || 0); }
    async bytes() { return new Uint8Array(0); }
    // A recording read for a report: its name stands in for its bytes.
    async base64() { return Buffer.from(this.name).toString("base64"); }
    move(dest) {
      const to = dest instanceof Directory ? new File(dest, this.name) : dest;
      fs.files.set(to.uri, fs.files.get(this.uri) || 0);
      fs.files.delete(this.uri);
      this.uri = to.uri;
    }
    static async downloadFileAsync(url, dest) {
      global.__downloads.push(url);
      // A test may hold a download open, to see what plays meanwhile.
      if (global.__downloadHold) await global.__downloadHold;
      if (global.__downloadFail && global.__downloadFail(url)) throw new Error("offline");
      const f = new File(dest, url.split("/").pop());
      fs.files.set(f.uri, 40000);
      return f;
    }
  }
  return { File, Directory, Paths: { cache: new Directory("file:///cache"), document: new Directory("file:///documents") } };
});
/* The legacy file-system API, which src/update.js uses for a download with
   progress and for the content URI the package installer reads. The same
   in-memory store as above (global.__fs), so a file one API wrote the other
   sees. createDownloadResumable records the URL on __downloads, reports one
   progress step, and honours __downloadFail and __downloadHold like the new
   API's download does; getContentUriAsync answers content:// for a file that
   exists. */
jest.mock("expo-file-system/legacy", () => {
  jest.requireMock("expo-file-system");                 // whichever is required first, one store
  const fs = global.__fs;
  const cacheDirectory = "file:///cache/";
  return {
    cacheDirectory,
    getInfoAsync: async (uri) => (fs.files.has(uri) ? { exists: true, uri, size: fs.files.get(uri) } : { exists: false, uri }),
    deleteAsync: async (uri) => { fs.files.delete(uri); },
    readDirectoryAsync: async (dir) => [...fs.files.keys()].filter((u) => u.startsWith(dir)).map((u) => u.slice(dir.length)),
    getContentUriAsync: async (uri) => {
      if (!fs.files.has(uri)) throw new Error("no such file");
      return "content://app.provider/cache/" + uri.split("/").pop();
    },
    createDownloadResumable: (url, fileUri, options, callback) => {
      let cancelled = false;
      return {
        cancelAsync: async () => { cancelled = true; },
        downloadAsync: async () => {
          global.__downloads.push(url);
          if (callback) callback({ totalBytesWritten: 50 * 1048576, totalBytesExpectedToWrite: global.__downloadSize || 0 });
          if (global.__downloadHold) await global.__downloadHold;
          if (cancelled) return undefined;
          if (global.__downloadFail && global.__downloadFail(url)) throw new Error("offline");
          fs.files.set(fileUri, global.__downloadSize || 40000);
          return { uri: fileUri, status: 200 };
        },
      };
    },
  };
});
/* Android's package installer, asked for through an intent: what it was asked
   is on __intents; __intentFail makes the phone refuse. */
global.__intents = [];
global.__intentFail = false;
jest.mock("expo-intent-launcher", () => ({
  startActivityAsync: jest.fn(async (action, params) => {
    global.__intents.push({ action, ...params });
    if (global.__intentFail) throw new Error("No Activity found to handle Intent");
    return { resultCode: -1 };
  }),
}));

/* Animations land on their final value at once.
 *
 * jest-expo handles the driver, but not the clock: a 240 ms fade runs on real
 * timers inside RNTL, so a `render()` returns a tree at opacity 0 and the frames
 * that follow update state outside `act()` — a warning per frame and an assertion
 * racing the animation. The suites assert structure, never motion (§20a: native
 * has no visual suite), so the end state is the only frame that carries meaning.
 *
 * This is the same end state the reduced-motion path in `src/guide.js` produces,
 * which means the default test run also exercises what a learner with motion
 * turned off sees. `Animated.Value` and `interpolate` are untouched, so anything
 * derived from an animated value still reads correctly. */
{
  const { Animated } = require("react-native");
  const settle = (value, config) => ({
    start: (cb) => {
      if (config && config.toValue !== undefined) {
        if (typeof config.toValue === "object" && config.toValue !== null) {
          value.setValue(config.toValue.__getValue ? config.toValue.__getValue() : 0);
        } else {
          value.setValue(config.toValue);
        }
      }
      if (cb) cb({ finished: true });
    },
    stop: () => {},
    reset: () => {},
  });
  Animated.timing = settle;
  Animated.spring = settle;
  Animated.decay = settle;
}

/* The microphone grant is cached for the life of the process (speech.js); each
   test starts as a fresh install would, asked again. */
beforeEach(() => { require("./src/speech").forgetMicPermission(); });
/* Where the learner was in Immerse lives in module memory (immerse.js), so a
   search typed in one test would be waiting in the next. */
beforeEach(() => { require("./src/immerse").resetImmerse(); });
beforeEach(() => { require("./src/resume").resetResume(); });
/* The suites' colour assertions are written against the light palette; the
   app opens dark (appearance.js DEFAULT_SCHEME), which appearance.test.js
   asserts on its own after resetting this. */
/* And on the Classic theme: the suites read colours and edges off the tree
   that are Classic's, and the default theme is the owner's to change (Night
   since 2026-12-01). themes.test.js and metro.test.js choose their own. */
beforeEach(() => { const a = require("./src/appearance"); a.setTheme("classic"); a.setAppearance("light"); });
/* Study opens on its options since 2026-10-05 (the owner: "Each time the
   person clicks study, they'll encounter the options"); a suite about the
   cards presses Start, as the learner does. A no-op when the screen is
   already past it (a round handed in deals itself). */
/* A screen's options open from the header menu (src/headermenu.js), which
   no test mounts: this opens what the menu's row would. */
global.__openOptions = async () => {
  const { act } = require("@testing-library/react-native");
  const { openScreenOptions } = require("./src/headermenu");
  let opened = false;
  await act(async () => { opened = openScreenOptions(); });
  if (!opened) throw new Error("no screen has registered options with useHeaderOptions");
};
global.__startStudy = async () => {
  const { screen, fireEvent, act } = require("@testing-library/react-native");
  const go = await screen.findByTestId("study-go").catch(() => null);
  if (go) await act(async () => { fireEvent.press(go); });
};
