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
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { config } from "dotenv";
import { Assistant, request } from "./assistant";
import { Queue } from "./runtime";
import { Notice, fact } from "./memory";
import { setupQuick, chord } from "./quick";

const testing = process.argv.includes("--peep-test");
if (testing) {
  app.setPath("userData", join(process.cwd(), ".test-desktop"));
  delete process.env.GENIFFY_API_KEY;
  delete process.env.OPENAI_API_KEY;
} else {
  if (process.argv.includes("--demo-profile"))
    app.setPath("userData", join(process.cwd(), ".test-recording"));
  config({
    quiet: true,
    path: join(
      app.isPackaged
        ? app.getPath("exe").replace(/[\\/][^\\/]+$/, "")
        : process.cwd(),
      ".env",
    ),
  });
}
let win: BrowserWindow,
  tray: Tray,
  queue: Queue,
  bot: Assistant,
  voice: ChildProcess | undefined;
let locked = false,
  warning = "",
  refreshing = false;
function speech() {
  if (voice) throw new Notice("Already listening.");
  return new Promise<string>((resolve, reject) => {
    const script =
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $r=New-Object System.Speech.Recognition.SpeechRecognitionEngine; try{$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar)); $r.SetInputToDefaultAudioDevice(); $r.Recognize([TimeSpan]::FromSeconds(7)).Text}finally{$r.Dispose()}";
    const p = (voice = spawn(
      join(
        process.env.SystemRoot!,
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        windowsHide: true,
        timeout: 15000,
        env: {
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          USERPROFILE: process.env.USERPROFILE,
        },
      },
    ));
    let text = "";
    p.stdout!.setEncoding("utf8").on("data", (c) => (text += c));
    p.on("error", () =>
      reject(new Notice("Speech unavailable. Type instead.")),
    );
    p.on("close", () => {
      voice = undefined;
      text.trim()
        ? resolve(text.trim())
        : reject(
            new Notice(
              "No speech recognized. Check the Windows microphone or type instead.",
            ),
          );
    });
  });
}
function show(page = "home", passive = false) {
  if (locked) return;
  const { workArea: w } = screen.getDisplayNearestPoint(
    screen.getCursorScreenPoint(),
  );
  win.setPosition(
    Math.round(w.x + (w.width - win.getBounds().width) / 2),
    w.y + 12,
  );
  if (passive) win.showInactive();
  else {
    win.show();
    win.focus();
  }
  win.webContents.send("open", page);
}
function hide() {
  voice?.kill();
  win.hide();
}
function tick() {
  if (locked) return;
  try {
    for (const j of queue.due()) {
      queue.change(j, "showing");
      show("alarm", true);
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
        spoken: !!queue.data.spoken,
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
            s.enabled = r.enabled;
            s.quick = r.quick;
            s.spoken = r.spoken;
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
  const quick = await setupQuick(
    bot,
    () => locked || !!voice,
    (text, card) => {
      show();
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
  if (!register(queue.data.shortcut)) {
    warning = "Shortcut busy. Choose a different shortcut in Settings.";
    show("settings");
  }
  if (!quick.register(queue.data.quick ?? 0)) {
    warning += " Hold shortcut unavailable. Choose another in Settings.";
    show("settings");
  }
  powerMonitor.on("resume", tick);
  powerMonitor.on("lock-screen", () => {
    locked = true;
    quick.cancel();
    hide();
  });
  powerMonitor.on("unlock-screen", () => {
    locked = false;
    tick();
  });
  setInterval(tick, 500);
  tick();
  setInterval(refresh, 6000);
  void refresh();
  if (testing || process.argv.includes("--open")) show();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) show();
  });
  app.whenReady().then(start);
}
app.on("will-quit", () => globalShortcut.unregisterAll());
