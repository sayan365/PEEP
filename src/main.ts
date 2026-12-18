import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  ipcMain,
  powerMonitor,
  screen,
} from "electron";
import { dirname, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { config } from "dotenv";
import { Assistant, request } from "./assistant";
import { Queue, type Job } from "./runtime";
import { Notice, fact } from "./memory";
import { setupQuick, chord } from "./quick";
import { transcribe } from "./whisper";

const testing = process.argv.includes("--peep-test");
const background = process.argv.includes("--background");
if (testing) {
  app.setPath("userData", join(process.cwd(), ".test-desktop"));
  delete process.env.GENIFFY_API_KEY;
  delete process.env.OPENAI_API_KEY;
} else {
  if (process.argv.includes("--demo-profile"))
    app.setPath("userData", join(process.cwd(), ".test-recording"));
  const base = app.isPackaged ? dirname(app.getPath("exe")) : process.cwd();
  const pointer = join(base, "peep-config-path.txt");
  const path =
    app.isPackaged && existsSync(pointer)
      ? readFileSync(pointer, "utf8").trim()
      : join(base, ".env");
  config({ quiet: true, path });
}
let win: BrowserWindow,
  alertWindow: BrowserWindow,
  tray: Tray,
  queue: Queue,
  bot: Assistant,
  voice: ChildProcess | undefined;
let locked = false,
  warning = "",
  refreshing = false;
const currentAlerts = new Set<string>();
function speech() {
  if (voice) throw new Notice("Already listening.");
  return new Promise<string>((resolve, reject) => {
    const p = (voice = spawn(join(__dirname, "PeepCapture.exe"), ["--button"], {
      windowsHide: true,
      timeout: 14000,
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        USERPROFILE: process.env.USERPROFILE,
      },
    }));
    let text = "";
    p.stdout!.setEncoding("utf8").on("data", (c) => (text += c));
    p.on("error", () =>
      reject(new Notice("Speech unavailable. Type instead.")),
    );
    p.on("close", () => {
      voice = undefined;
      const pcm = text.trim().split(/\r?\n/).at(-1);
      pcm?.startsWith("pcm ")
        ? transcribe(pcm.slice(4), bot.q.data.voiceLanguage).then(
            (result) => resolve(result.text),
            reject,
          )
        : reject(
            new Notice(
              "No speech recognized. Check the Windows microphone or type instead.",
            ),
          );
    });
  });
}
function show(page = "home") {
  if (locked) return;
  const { workArea: w } = screen.getDisplayNearestPoint(
    screen.getCursorScreenPoint(),
  );
  win.setPosition(
    Math.round(w.x + (w.width - win.getBounds().width) / 2),
    w.y + 12,
  );
  win.show();
  win.focus();
  win.webContents.send("open", page);
}
function hide() {
  voice?.kill();
  win.hide();
  win.webContents.send("composer-hidden");
}
function showAlerts(jobs: Job[]) {
  const { workArea } = screen.getDisplayNearestPoint(
    screen.getCursorScreenPoint(),
  );
  alertWindow.setPosition(
    workArea.x + workArea.width - alertWindow.getBounds().width - 12,
    workArea.y + 12,
  );
  if (!alertWindow.isVisible()) alertWindow.showInactive();
  alertWindow.webContents.send("timed-alert", {
    jobs,
    chime: queue.data.chime ?? true,
  });
}
function tick(force = false) {
  if (locked) return;
  try {
    for (const job of queue.due()) {
      queue.change(job, "showing");
      currentAlerts.add(job.id);
      force = true;
    }
    const visible = queue.data.jobs.filter(
      (job) =>
        currentAlerts.has(job.id) &&
        (job.status === "showing" || job.status === "delivered"),
    );
    if (visible.length !== currentAlerts.size) {
      currentAlerts.clear();
      for (const job of visible) currentAlerts.add(job.id);
      force = true;
    }
    if (!visible.length) {
      if (alertWindow.isVisible()) alertWindow.hide();
    } else if (force || !alertWindow.isVisible()) {
      showAlerts(visible.sort((a, b) => b.time!.due - a.time!.due));
    }
  } catch {
    warning = "Could not persist alert. Check disk space.";
  }
}
function register(key: string) {
  return globalShortcut.register(key, () => show());
}
function icon() {
  const data = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      if (((x - 15.5) / 15) ** 2 + ((y - 16) / 13) ** 2 < 1) {
        const eye =
          (Math.abs(x - 10) < 2 || Math.abs(x - 21) < 2) &&
          Math.abs(y - 16) < 4;
        data.set(
          eye ? [46, 34, 35, 255] : [255, 181, 199, 255],
          (y * 32 + x) * 4,
        );
      }
    }
  return nativeImage.createFromBitmap(data, { width: 32, height: 32 });
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    await bot.refresh();
  } catch {
  } finally {
    refreshing = false;
  }
}
async function start() {
  queue = new Queue(join(app.getPath("userData"), "queue.json"));
  bot = new Assistant(queue);
  win = new BrowserWindow({
    width: 432,
    height: 200,
    transparent: true,
    frame: false,
    resizable: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _p, cb) =>
    cb(false),
  );
  win.on("close", (e) => {
    e.preventDefault();
    hide();
  });
  app.on("before-quit", () => {
    voice?.kill();
    win.removeAllListeners("close");
  });
  ipcMain.handle("peep", async (event, payload) => {
    try {
      if (event.senderFrame !== win.webContents.mainFrame)
        throw new Notice("Invalid frame.");
      const r = request.parse(payload);
      const state = () => ({
        jobs: queue.data.jobs,
        enabled: queue.data.enabled,
        connected: bot.connected,
        ai: !!process.env.OPENAI_API_KEY,
        shortcut: queue.data.shortcut,
        quick: queue.data.quick ?? 0,
        voiceLanguage: queue.data.voiceLanguage ?? "auto",
        hindiScript: queue.data.hindiScript ?? "latin",
        spoken: !!queue.data.spoken,
        chime: queue.data.chime ?? true,
        warning,
      });
      switch (r.op) {
        case "state":
          return state();
        case "resize":
          win.setSize(432, Math.min(610, Math.max(120, Math.ceil(r.height))));
          return;
        case "hide":
          hide();
          return;
        case "voice":
          return { text: await speech() };
        case "quitVoice":
          voice?.kill();
          return;
        case "settings": {
          const old = queue.data.shortcut;
          const oldQuick = queue.data.quick ?? 0;
          if (r.shortcut === chord(r.quick))
            throw new Notice("Choose two different shortcuts.");
          if (oldQuick !== r.quick && !quick.register(r.quick))
            throw new Notice("Hold shortcut is in use. Try a different key.");
          if (r.shortcut !== old) {
            if (!register(r.shortcut)) {
              if (oldQuick !== r.quick)
                globalShortcut.unregister(chord(r.quick));
              throw new Notice("Shortcut unavailable.");
            }
            globalShortcut.unregister(old);
            warning = "";
          }
          if (oldQuick !== r.quick) {
            globalShortcut.unregister(chord(oldQuick));
            warning = "";
          }
          queue.edit((s) => {
            s.shortcut = r.shortcut;
            if (!r.enabled) bot.previous = undefined;
            s.enabled = r.enabled;
            s.quick = r.quick;
            if (r.voiceLanguage) s.voiceLanguage = r.voiceLanguage;
            if (r.hindiScript) s.hindiScript = r.hindiScript;
            s.spoken = r.spoken;
            s.chime = r.chime;
          });
          return state();
        }
        case "job": {
          const j = queue.get(r.id, r.rev);
          if (
            (r.action === "delivered" && j.status !== "showing") ||
            (r.action === "pending" && (j.time || j.status !== "delivered")) ||
            (r.action === "snoozed" && (!j.time || j.status !== "delivered")) ||
            j.status === "canceled"
          )
            throw new Notice("Action no longer available.");
          queue.change(j, r.action);
          return state();
        }
        case "list": {
          const m = bot.mem();
          const [f, s] = await Promise.all([
            m.memories.list({ limit: 60 }),
            m.sources.list({ limit: 20 }),
          ]);
          return {
            facts: f.memories.map(fact),
            sources: s.sources.map(({ id, status }) => ({ id, status })),
          };
        }
        default:
          return await bot.run(r);
      }
    } catch (e) {
      return {
        error:
          e instanceof Notice
            ? e.message
            : "Request failed. Check network, credentials and quota. Inspect Memories before retrying a save.",
      };
    }
  });
  await win.loadFile(join(__dirname, "../dist/index.html"));
  alertWindow = new BrowserWindow({
    width: 340,
    height: 212,
    transparent: true,
    frame: false,
    resizable: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  alertWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  alertWindow.webContents.on("will-navigate", (e) => e.preventDefault());
  ipcMain.on("timed-alert-size", (event, height: unknown) => {
    if (
      event.senderFrame !== alertWindow.webContents.mainFrame ||
      typeof height !== "number" ||
      !Number.isFinite(height)
    )
      return;
    const maxHeight = Math.min(
      420,
      screen.getDisplayMatching(alertWindow.getBounds()).workArea.height - 30,
    );
    alertWindow.setSize(
      340,
      Math.max(108, Math.min(maxHeight, Math.ceil(height) + 24)),
    );
  });
  ipcMain.handle(
    "timed-alert-action",
    (event, id: unknown, rev: unknown, action: unknown) => {
      if (
        event.senderFrame !== alertWindow.webContents.mainFrame ||
        !alertWindow.isVisible() ||
        locked ||
        typeof id !== "string" ||
        !currentAlerts.has(id) ||
        typeof rev !== "number"
      )
        return { error: "Alert no longer available." };
      try {
        const job = queue.get(id, rev);
        if (action === "delivered" && job.status === "showing") {
          queue.change(job, "delivered");
          return { job: queue.get(id, rev + 1) };
        }
        if (
          (action === "done" ||
            action === "snoozed" ||
            action === "dismissed") &&
          job.status === "delivered"
        ) {
          queue.change(job, action);
          currentAlerts.delete(id);
          tick(true);
          return {};
        }
        return { error: "Action no longer available." };
      } catch {
        return { error: "Could not update the reminder. Try again." };
      }
    },
  );
  await alertWindow.loadFile(join(__dirname, "../dist/index.html"), {
    hash: "alert",
  });
  const quick = await setupQuick(
    bot,
    () => locked || !!voice,
    (text, card) => {
      win.webContents.send("review", { text, card });
    },
    testing && process.argv.includes("--speech-test"),
  );
  app.on("before-quit", quick.close);
  tray = new Tray(icon());
  tray.setToolTip("PEEP · Your second memory");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...[
        ["Open PEEP", "home"],
        ["Upcoming reminders", "upcoming"],
        ["Memories", "memories"],
        ["Settings", "settings"],
      ].map(([label, page]) => ({ label, click: () => show(page) })),
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", () => show());
  function bindShortcuts() {
    const full = queue.data.shortcut,
      key = queue.data.quick ?? 0;
    const ok = globalShortcut.isRegistered(full) || register(full);
    const hold = globalShortcut.isRegistered(chord(key)) || quick.register(key);
    warning =
      ok && hold
        ? ""
        : "Shortcut unavailable. Choose a different shortcut in Settings.";
    tray.setToolTip(warning || "PEEP · Your second memory");
  }
  bindShortcuts();
  if (warning && !background) show("settings");
  let retry: NodeJS.Timeout | undefined;
  function recover() {
    globalShortcut.unregisterAll();
    bindShortcuts();
    clearTimeout(retry);
    if (warning) retry = setTimeout(bindShortcuts, 2500);
    quick.recover();
    tick();
    void refresh();
  }
  powerMonitor.on("suspend", () => {
    quick.cancel();
    hide();
    alertWindow.hide();
  });
  powerMonitor.on("resume", recover);
  powerMonitor.on("lock-screen", () => {
    locked = true;
    quick.cancel();
    hide();
    alertWindow.hide();
  });
  powerMonitor.on("unlock-screen", () => {
    locked = false;
    recover();
  });
  setInterval(tick, 500);
  tick();
  setInterval(refresh, 6000);
  void refresh();
  if (!background && (testing || process.argv.includes("--open"))) show();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_, argv) => {
    if (win && !argv.includes("--background")) show();
  });
  app.whenReady().then(start);
}
app.on("will-quit", () => globalShortcut.unregisterAll());
