// Capture only the two PEEP windows, never the desktop or microphone.
const { _electron, chromium } = require("playwright");
const {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} = require("node:fs");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");
const { Geniffy } = require("geniffy");
require("dotenv").config({ quiet: true });
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const folder = mkdtempSync(".test-film-");
let app,
  page,
  browser,
  mem,
  stage,
  frame = 0,
  run = true,
  visible = true;
async function launch() {
  app = await _electron.launch({
    executablePath: resolve("release/PEEP-win-x64/PEEP.exe"),
    cwd: resolve(folder),
    args: ["--demo-profile", "--open"],
  });
  page = await app.firstWindow();
  await page.getByLabel("Message").waitFor();
  await page.getByText("Memory on").waitFor({ timeout: 8000 });
  const state = JSON.parse(
    readFileSync(join(folder, ".test-recording", "queue.json")),
  );
  mem = new Geniffy().space("peep_user_" + state.profile);
  visible = true;
}
async function caption(part, title, body) {
  console.log(part, title);
  await stage.evaluate(
    ([part, title, body]) => {
      document.querySelector("small").textContent = part;
      document.querySelector("h1").textContent = title;
      document.querySelector("p").textContent = body;
    },
    [part, title, body],
  );
}
async function capture() {
  while (run) {
    const start = Date.now();
    try {
      const src =
        visible && page && !page.isClosed()
          ? "data:image/png;base64," +
            (
              await page.screenshot({ omitBackground: true, timeout: 1200 })
            ).toString("base64")
          : "";
      await stage.evaluate(async (src) => {
        const img = document.querySelector("img");
        img.hidden = !src;
        if (src) {
          img.src = src;
          await img.decode();
        }
      }, src);
      const jpg = await stage.screenshot({ type: "jpeg", quality: 92 });
      writeFileSync(
        join(folder, String(frame++).padStart(5, "0") + ".jpg"),
        jpg,
      );
    } catch {}
    await sleep(Math.max(0, 200 - Date.now() + start));
  }
}
async function say(text) {
  const input = page.getByLabel("Message");
  await input.pressSequentially(text, { delay: 47 });
  await sleep(650);
  await input.press("Enter");
  await page
    .getByLabel("Message")
    .or(page.locator(".answer .row"))
    .first()
    .waitFor({ timeout: 22000 });
  await page.locator(".answer").waitFor({ timeout: 22000 });
  await sleep(2100);
}
async function choose(name) {
  await page
    .getByRole("button", { name, exact: true })
    .click({ timeout: 5000 });
  await page.locator(".answer > small").first().waitFor({ timeout: 16000 });
  const source = (
    await page.locator(".answer > small").first().innerText()
  ).replace("Source ", "");
  await sleep(3000);
  return source;
}
async function turn() {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  stage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await stage.setContent(
    "<style>body{margin:0;background:#eeecf6;color:#252034;font-family:Segoe UI,sans-serif}main{width:480px;position:absolute;left:90px;top:200px}small{font-size:19px;font-weight:650;color:#6951b3}h1{font-size:55px;line-height:1.08;letter-spacing:-2px;margin:20px 0}p{font-size:25px;color:#504965;line-height:1.45}img{width:508px;position:absolute;left:670px;top:50%;transform:translateY(-50%)}header,footer{position:absolute;left:90px;font-size:22px;font-weight:700;top:54px}footer{top:auto;bottom:48px;font-size:16px;color:#645d78;font-weight:500}</style><header>peep</header><main><small></small><h1></h1><p></p></main><img hidden><footer>PEEP for Windows &nbsp; / &nbsp; Recorded app session with synthetic notes</footer>",
  );
  await launch();
  await caption(
    "PEEP   /   Your second memory",
    "Keep a thought close.",
    "Hold Ctrl + Space to speak. Open the full view with Ctrl + Shift + Space. This demo uses typed input.",
  );
  const recording = capture();
  await sleep(5500);
  await caption(
    "01   /   Save",
    "A list from Mom",
    "PEEP asks before saving a typed note. The list belongs to this profile’s Geniffy space.",
  );
  await say("Mom asked me to buy milk, eggs and potatoes.");
  const first = await choose("Remember");
  await caption(
    "01   /   Save",
    "A reminder without a date",
    "The watch should come up on a future shopping trip. Only a later PEEP conversation can trigger it.",
  );
  await say(
    "Next time I talk about going to the market, remind me to pick up my repaired watch.",
  );
  const second = await choose("Arm reminder");
  await page.getByLabel("Memories").click();
  await caption(
    "01   /   Learn",
    "Follow the source",
    "Each note has its own source. Geniffy learns facts from those notes before PEEP uses them.",
  );
  await page.locator("summary").first().click();
  for (const id of [first, second]) {
    const status = await mem.sources.wait(id, { timeoutMs: 90000 });
    if (status.status !== "learned") throw Error("Learning failed");
  }
  await page.getByText("Refresh").click();
  await sleep(4500);
  await caption(
    "02   /   Return",
    "A fresh process",
    "PEEP quits completely. The same profile reconnects to its own space without a local transcript.",
  );
  visible = false;
  await app.close();
  app = null;
  await sleep(2500);
  await launch();
  await sleep(3000);
  await caption(
    "03   /   Retrieve",
    "Different words, same errand",
    "A question about groceries brings back the shopping list and a separate reminder about the watch.",
  );
  await say("I'm heading out to buy groceries. What do I need?");
  await page.getByText("As you asked").waitFor({ timeout: 5000 });
  await sleep(5500);
  await page.getByText(/Memory evidence/).click();
  await caption(
    "03   /   Inspect",
    "Why did it appear?",
    "The reminder explains the match. Expand the evidence to see which learned facts supplied the answer.",
  );
  await sleep(7000);
  await caption(
    "04   /   Continue",
    "Add one more thing",
    "PEEP proposes an updated list. Review it before replacing the saved version.",
  );
  await say("Also add bread.");
  const third = await choose("Correct");
  await page.getByLabel("Memories").click();
  await mem.sources.wait(third, { timeoutMs: 90000 });
  await page.getByText("Refresh").click();
  await sleep(3000);
  await page.getByLabel("Home").click();
  await caption(
    "04   /   Continue",
    "One reminder was enough",
    "The list now includes bread. The watch reminder stays quiet until explicitly re-armed.",
  );
  await say("What did Mom ask me to buy?");
  await page.getByText(/bread/i).first().waitFor({ timeout: 5000 });
  await sleep(5500);
  await caption(
    "Memory off",
    "What stays on the device?",
    "Turn off Geniffy. PEEP can still run a timer, but it cannot reconstruct the shopping list.",
  );
  await page.getByLabel("Settings").click();
  await page.getByLabel("Use Geniffy memory").uncheck();
  await sleep(2500);
  await page.getByText("Apply").click();
  await page.getByLabel("Message").fill("What did Mom ask me to buy?");
  await page.getByLabel("Message").press("Enter");
  await page.locator(".error").waitFor();
  await sleep(4000);
  await caption(
    "Local delivery",
    "A short timer",
    "The main process saves the due time. The overlay can disappear while the queue keeps running.",
  );
  await page
    .getByLabel("Message")
    .fill("Remind me in 15 seconds to check the oven");
  await page.getByLabel("Message").press("Enter");
  await sleep(1800);
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await sleep(2800);
  await page.keyboard.press("Escape");
  visible = false;
  await caption(
    "Waiting for the timer",
    "Back to work",
    "No screen reading. No background microphone. Only a local clock check while PEEP runs.",
  );
  await page.getByText("Snooze 5 min").waitFor({ timeout: 22000 });
  visible = true;
  await caption(
    "Delivered",
    "Right on time",
    "Mark it done, snooze for five minutes, or dismiss the prompt.",
  );
  await sleep(5400);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByLabel("Upcoming").click();
  await caption(
    "PEEP   /   Your second memory",
    "One small shortcut",
    "Geniffy remembers the context. The local scheduler handles the clock.",
  );
  await sleep(5000);
  run = false;
  await recording;
  mkdirSync("release", { recursive: true });
  const result = spawnSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-framerate",
      frame + "/180",
      "-i",
      join(folder, "%05d.jpg"),
      "-vf",
      "fps=24,format=yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "19",
      "-movflags",
      "+faststart",
      "release/PEEP-demo.mp4",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) throw Error("Video encode failed");
}
turn()
  .catch((e) => {
    console.error(e.message.slice(0, 350));
    process.exitCode = 1;
  })
  .finally(async () => {
    run = false;
    if (app) await app.close();
    if (browser) await browser.close();
    if (mem)
      for (const source of (await mem.sources.list()).sources)
        await mem.sources.delete(source.id);
  });
