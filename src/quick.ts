import { BrowserWindow, screen, globalShortcut, ipcMain } from "electron";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import type { Assistant, Card } from "./assistant";

export const chord = (key: number) => (key ? "Ctrl+F" + key : "Ctrl+Space");
import {
  closing,
  quickNote,
  saveProblem,
  preview,
  readingClock,
  readingTime,
} from "./quick-note";
import { VoiceStream } from "./voice-stream";
export async function setupQuick(
  bot: Assistant,
  blocked: () => boolean,
  detail: (text: string, card?: Card) => void,
  synthetic = false,
) {
  const box = new BrowserWindow({
    width: 330,
    height: 440,
    show: false,
    focusable: false,
    frame: false,
    resizable: false,
    transparent: true,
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
  box.setIgnoreMouseEvents(true);
  box.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  box.webContents.on("will-navigate", (e) => e.preventDefault());
  await box.loadFile(join(__dirname, "../dist/index.html"), { hash: "quick" });
  let phase = "idle",
    ready = false,
    timeout: NodeJS.Timeout | undefined,
    epoch = 0;
  let worker = launch();
  let stream: VoiceStream | undefined;
  let reachedLimit = false;
  let previewText = "";
  let currentLevel = 0;
  const traceRequest = join(dirname(bot.q.file), "next-voice-test.json");
  const traceResult = join(dirname(bot.q.file), "voice-test-result.json");
  let trace: { transcript?: string; release?: number } | undefined;
  function recordTest(answer: string) {
    if (trace?.release === undefined) return;
    const result = {
      transcript: trace.transcript,
      answer,
      afterReleaseMs: Date.now() - trace.release,
    };
    trace = undefined;
    try {
      writeFileSync(traceResult, JSON.stringify(result, null, 2));
    } catch {}
  }
  let pending: { id: string; rev: number } | undefined;
  function acknowledge(
    event: Electron.IpcMainEvent,
    id: unknown,
    rev: unknown,
  ) {
    if (
      event.sender !== box.webContents ||
      !box.isVisible() ||
      !pending ||
      id !== pending.id ||
      rev !== pending.rev
    )
      return;
    const job = bot.q.data.jobs.find(
      (j) => j.id === id && j.rev === rev && !j.time && j.status === "showing",
    );
    if (job) bot.q.change(job, "delivered");
    pending = undefined;
  }
  ipcMain.on("quick-shown", acknowledge);
  let size: { width: number; height: number; top: number } | undefined;
  function measure(
    event: Electron.IpcMainEvent,
    width: number,
    height: number,
    top: number,
  ) {
    if (
      event.sender === box.webContents &&
      phase === "reply" &&
      [width, height, top].every(Number.isFinite)
    )
      size = { width, height, top };
  }
  ipcMain.on("quick-size", measure);
  function read(ms: number) {
    size = undefined;
    const expired = readingClock(ms, performance.now());
    function tick() {
      const p = screen.getCursorScreenPoint(),
        b = box.getContentBounds();
      const x = Math.abs(p.x - b.x - b.width / 2),
        y = p.y - b.y;
      const hover =
        !!size &&
        y >= 0 &&
        y <= size.top + size.height + 5 &&
        x <= (y < size.top - 5 ? 42 : size.width / 2 + 5);
      if (expired(performance.now(), hover)) return hide();
      timeout = setTimeout(tick, 100);
    }
    tick();
  }
  function launch() {
    const child = spawn(
      join(__dirname, "PeepCapture.exe"),
      synthetic ? ["--selftest"] : [],
      {
        windowsHide: true,
        env: {
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          USERPROFILE: process.env.USERPROFILE,
          LOCALAPPDATA: process.env.LOCALAPPDATA,
        },
      },
    );
    return child;
  }
  const send = (state: string, message = "", level = 0) =>
    box.webContents.send("quick", { state, message, level });
  function hide() {
    clearTimeout(timeout);
    phase = "idle";
    box.hide();
    send("idle");
  }
  function finish(message: string, ms = 2700) {
    clearTimeout(timeout);
    if (!message) {
      hide();
      return;
    }
    phase = "reply";
    recordTest(message);
    send("reply", message);
    timeout = setTimeout(hide, ms);
  }
  function start() {
    if (
      blocked() ||
      phase === "listening" ||
      phase === "processing" ||
      phase === "starting"
    )
      return;
    clearTimeout(timeout);
    const w = screen.getDisplayNearestPoint(
      screen.getCursorScreenPoint(),
    ).workArea;
    box.setPosition(Math.round(w.x + (w.width - 330) / 2), w.y + 4);
    box.showInactive();
    if (!ready) return finish("Voice unavailable. Try typing.");
    if (bot.busy) return finish("Still working…");
    if (bot.actions.length)
      return finish("Review or cancel in " + bot.q.data.shortcut + ".", 6500);
    phase = "starting";
    trace = undefined;
    try {
      const request = JSON.parse(readFileSync(traceRequest, "utf8"));
      unlinkSync(traceRequest);
      if (request.until > Date.now()) trace = {};
    } catch {}
    previewText = "";
    currentLevel = 0;
    reachedLimit = false;
    send(phase);
    worker.stdin.write((bot.q.data.quick ?? 0) + "\n");
    timeout = setTimeout(() => {
      stream?.cancel();
      worker.stdin.write("cancel\n");
      finish("Try again");
    }, 95000);
  }
  function connect() {
    worker.stdin.on("error", () => {});
    worker.on("error", () => {
      ready = false;
    });
    worker.on("exit", () => {
      ready = false;
      if (phase === "listening") stream?.cancel();
      if (phase === "listening" || phase === "starting")
        finish("Voice unavailable");
    });
    createInterface({ input: worker.stdout }).on("line", async (line) => {
      if (line === "ready") {
        ready = true;
        return;
      }
      if (synthetic && line === "listening") {
        phase = "starting";
        box.showInactive();
      }
      if (phase === "idle" || phase === "reply") return;
      if (line.startsWith("frame ")) {
        stream?.push(Buffer.from(line.slice(6), "base64"));
        return;
      }
      if (line === "limit") {
        reachedLimit = true;
        return;
      }
      if (line.startsWith("level ")) {
        currentLevel = Number(line.slice(6));
        if (phase === "listening") send("listening", previewText, currentLevel);
        return;
      }
      if (line === "listening" || line.startsWith("processing")) {
        if (line === "listening") {
          stream = new VoiceStream(
            bot.q.data.voiceLanguage ?? "auto",
            undefined,
            (text) => {
              if (phase !== "listening") return;
              previewText = text.slice(-260);
              send("listening", previewText, currentLevel);
            },
          );
        } else if (trace) trace.release = Number(line.slice(11)) || Date.now();
        phase = line === "listening" ? line : "processing";
        send(phase);
        return;
      }
      clearTimeout(timeout);
      const capture = stream;
      if (!line.startsWith("pcm ")) {
        capture?.cancel();
        stream = undefined;
      }
      if (line === "empty" || line === "canceled")
        return finish("Didn’t catch that");
      if (line === "error") return finish("Check microphone access");
      if (!line.startsWith("pcm ")) return;
      const turn = epoch;
      let resultText;
      try {
        if (!capture) throw new Error("Missing capture");
        resultText = await capture.finish(Buffer.from(line.slice(4), "base64"));
      } catch {
        if (turn === epoch) finish("No clear speech. Try again.");
        return;
      } finally {
        if (stream === capture) stream = undefined;
      }
      if (turn !== epoch) return;
      const { text, uncertain } = resultText;
      if (trace) trace.transcript = text;
      if (synthetic) {
        finish(text, 5000);
        return;
      }
      if (closing(text)) {
        bot.previous = undefined;
        bot.waiting = undefined;
        return hide();
      }
      if (uncertain || reachedLimit || text.length > 1500) {
        if (text.length <= 1500) {
          detail(text, {
            message:
              "Check the full recording before sending. Some words may be missing.",
          });
          return finish(
            (reachedLimit ? "90-second limit." : "Speech unclear.") +
              " Review in " +
              bot.q.data.shortcut +
              ".",
            6500,
          );
        }
        return finish("Recording too long. Try a shorter phrase.", 4500);
      }
      send("processing");
      try {
        const result = await quickNote(bot, text);
        if (turn !== epoch) return;
        if (result.card) {
          detail("", result.card);
          return finish(
            "Review or cancel in " + bot.q.data.shortcut + ".",
            6500,
          );
        }
        if (result.answer) {
          const answer = preview(result.answer, bot.q.data.shortcut);
          if (answer.hint) detail("", result.answer);
          phase = "reply";
          const alert = result.answer.alerts?.[0];
          pending = alert ? { id: alert.id, rev: alert.rev } : undefined;
          recordTest(result.answer.message);
          box.webContents.send("quick", {
            state: "reply",
            level: 0,
            ...answer,
            ack: pending,
          });
          read(readingTime(answer));
          return;
        }
        if (result.speak && bot.q.data.spoken) worker.stdin.write("saved\n");
        finish(
          result.speak
            ? "Saved · " + result.message.slice(0, 160)
            : result.message,
          result.speak ? 4200 : 5500,
        );
      } catch (error) {
        if (turn === epoch) {
          const reason = saveProblem(error);
          detail(text, { message: reason });
          finish(reason + " Draft in " + bot.q.data.shortcut, 6500);
        }
      }
    });
  }
  connect();
  return {
    recover: () => {
      if (
        !synthetic &&
        (worker.exitCode !== null ||
          worker.signalCode !== null ||
          worker.stdin.destroyed)
      ) {
        ready = false;
        worker = launch();
        connect();
      }
    },
    register: (key: number) => globalShortcut.register(chord(key), start),
    cancel: () => {
      stream?.cancel();
      bot.previous = undefined;
      bot.waiting = undefined;
      epoch++;
      worker.stdin.write("cancel\n");
      hide();
    },
    close: () => {
      stream?.cancel();
      ipcMain.removeListener("quick-shown", acknowledge);
      ipcMain.removeListener("quick-size", measure);
      clearTimeout(timeout);
      worker.kill();
    },
  };
}
