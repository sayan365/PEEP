import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
async function reminderWindow(app: ElectronApplication) {
  await expect
    .poll(() => app.windows().some((p) => p.url().endsWith("#alert")))
    .toBe(true);
  return app.windows().find((p) => p.url().endsWith("#alert"))!;
}
async function openComposer(app: ElectronApplication) {
  await app.evaluate(({ app }) =>
    app.emit("second-instance", {}, ["PEEP.exe", "--open"], "", {}),
  );
}
test("Windows scheduler survives quit, shows once and snoozes", async () => {
  const launch = () => electron.launch({ args: [".", "--peep-test"] });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    page.on("pageerror", (e) => console.error(e.message));
    const message = page.getByLabel("Message");
    await expect(message).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: ".test-home.png" });
    expect(
      await app.evaluate(({ globalShortcut }) =>
        globalShortcut.isRegistered("Ctrl+Shift+Space"),
      ),
    ).toBe(true);
    const label = "Desk" + Date.now();
    await message.fill("Remind me in 60 seconds to " + label);
    const start = Date.now();
    await message.press("Enter");
    await page
      .getByRole("button", { name: "Schedule", exact: true })
      .click({ timeout: 5000 });
    await expect(page.getByText(/Scheduled ·/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => !w.webContents.getURL().includes("#quick"))
            ?.isVisible(),
        ),
      )
      .toBe(false);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await expect(page.getByLabel("Message")).toBeVisible();
    await page.keyboard.press("Escape");
    const reminder = await reminderWindow(app);
    await expect(reminder.getByText(label, { exact: true })).toBeVisible({
      timeout: 70000,
    });
    console.log("elapsed ms", Date.now() - start);
    await reminder.screenshot({ path: ".test-alert.png" });
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => !w.webContents.getURL().includes("#"))
          ?.isVisible(),
      ),
    ).toBe(false);
    await reminder.getByText("Snooze 5 min").click({ timeout: 3000 });
    await openComposer(app);
    await page.getByLabel("Upcoming").click();
    await expect(page.getByText(/snoozed/).last()).toBeVisible();
    await page
      .locator("article")
      .filter({ hasText: label })
      .getByText("Cancel alert")
      .click();
    await expect(
      page.locator("article").filter({ hasText: label }),
    ).toContainText("canceled");
  } finally {
    await app.close();
  }
});
test("hold shortcut, speech bridge and minimal overlay", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--speech-test"],
  });
  try {
    const page = await app.firstWindow();
    await expect.poll(() => app.windows().length).toBe(3);
    const quick = app.windows().find((p) => p.url().includes("#quick"))!;
    await expect
      .poll(() =>
        app.evaluate(({ globalShortcut }) =>
          globalShortcut.isRegistered("Ctrl+Space"),
        ),
      )
      .toBe(true);
    await expect(quick.getByText(/Remember to buy milk/i)).toBeVisible({
      timeout: 15000,
    });
    await quick.waitForTimeout(450);
    await quick.screenshot({ path: ".test-quick.png" });
    await expect
      .poll(
        () =>
          app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()
              .find((w) => w.webContents.getURL().includes("#quick"))
              ?.isVisible(),
          ),
        { timeout: 6500 },
      )
      .toBe(false);
    await page.getByLabel("Settings").click();
    await page.getByLabel("Hold to talk").selectOption("8");
    await page.getByText("Apply").click();
    await expect
      .poll(() =>
        app.evaluate(({ globalShortcut }) =>
          globalShortcut.isRegistered("Ctrl+F8"),
        ),
      )
      .toBe(true);
    await page.getByLabel("Settings").click();
    await page.getByLabel("Hold to talk").selectOption("0");
    await page.getByText("Apply").click();
    await expect
      .poll(() =>
        app.evaluate(({ globalShortcut }) =>
          globalShortcut.isRegistered("Ctrl+Space"),
        ),
      )
      .toBe(true);
  } finally {
    await app.close();
  }
});
test("timed reminders chime once and honor mute", async () => {
  const app = await electron.launch({ args: [".", "--peep-test"] });
  try {
    const page = await app.firstWindow();
    await page.getByLabel("Message").waitFor();
    const reminder = await reminderWindow(app);
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith("#alert"),
      )!.webContents;
      (globalThis as any).rings = 0;
      wc.on("audio-state-changed", (details) => {
        if (details.audible) (globalThis as any).rings++;
      });
    });
    for (const enabled of [true, false]) {
      await page.getByLabel("Settings").click();
      await page.getByLabel("Reminder chime").setChecked(enabled);
      await page.getByText("Apply").click();
      const label = "Chime" + Date.now();
      await page
        .getByLabel("Message")
        .fill("Remind me in 4 seconds to " + label);
      await page.getByLabel("Message").press("Enter");
      await page.getByRole("button", { name: "Schedule", exact: true }).click();
      await page.keyboard.press("Escape");
      await reminder
        .getByText(label, { exact: true })
        .waitFor({ timeout: 8000 });
      await page.waitForTimeout(1800);
      expect(await app.evaluate(() => (globalThis as any).rings)).toBe(1);
      await reminder
        .getByRole("button", {
          name: enabled ? "Done" : "Dismiss",
          exact: true,
        })
        .click();
      await openComposer(app);
    }
    await page.getByLabel("Settings").click();
    await page.getByLabel("Reminder chime").check();
    await page.getByText("Apply").click();
  } finally {
    await app.close();
  }
});
test("background launch, resume and unlock restore shortcuts without exposing the composer", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--background"],
  });
  try {
    await app.firstWindow();
    const ready = () =>
      app.evaluate(({ BrowserWindow, globalShortcut }) => ({
        visible: BrowserWindow.getAllWindows().some((w) => w.isVisible()),
        full: globalShortcut.isRegistered("Ctrl+Shift+Space"),
        hold: globalShortcut.isRegistered("Ctrl+Space"),
      }));
    const expected = { visible: false, full: true, hold: true };
    await expect.poll(ready).toEqual(expected);
    await app.evaluate(({ powerMonitor, globalShortcut, app }) => {
      powerMonitor.emit("suspend");
      globalShortcut.unregisterAll();
      powerMonitor.emit("resume");
      app.emit(
        "second-instance",
        {} as any,
        ["PEEP.exe", "--background"],
        "",
        {},
      );
    });
    await expect.poll(ready).toEqual(expected);
    await app.evaluate(({ powerMonitor, globalShortcut }) => {
      powerMonitor.emit("lock-screen");
      globalShortcut.unregisterAll();
      powerMonitor.emit("unlock-screen");
    });
    await expect.poll(ready).toEqual(expected);
  } finally {
    await app.close();
  }
});
test("quick list is visible without opening the detailed view", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--background"],
  });
  try {
    await expect
      .poll(() => app.windows().some((w) => w.url().includes("#quick")))
      .toBe(true);
    const box = app.windows().find((w) => w.url().includes("#quick"))!;
    await box
      .locator('body[data-quick-ready="true"]')
      .waitFor({ state: "attached" });
    for (const state of ["listening", "processing"]) {
      await app.evaluate(({ BrowserWindow }, state) => {
        const mini = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().includes("#quick"),
        )!;
        mini.showInactive();
        mini.webContents.send("quick", {
          state,
          message: state === "listening" ? "The soap costs twenty" : "",
          level: 40,
        });
      }, state);
      await expect(box.locator(".live-transcript")).toHaveCount(
        state === "listening" ? 1 : 0,
      );
    }
    const items = [
      "blue notebook",
      "green pencil",
      "yellow umbrella",
      "red folder",
    ];
    await app.evaluate(({ BrowserWindow }, items) => {
      const mini = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes("#quick"),
      )!;
      mini.showInactive();
      mini.webContents.send("quick", {
        state: "reply",
        message: "4 items",
        items,
        level: 0,
      });
    }, items);
    for (const item of items) await expect(box.getByText(item)).toBeVisible();
    await box.waitForTimeout(500);
    await box.screenshot({ path: ".test-shopping.png", omitBackground: true });
    expect(
      await app.evaluate(
        ({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length,
      ),
    ).toBe(1);
  } finally {
    await app.close();
  }
});

test("speech language can be changed from Settings", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--background"],
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings" }).dispatchEvent("click");
    const language = page.getByLabel("Speech language");
    const original = await language.inputValue();
    await expect(language.locator("option")).toHaveCount(4);
    const mode = original === "bn" ? "hi" : "bn";
    await language.selectOption(mode);
    await page.getByRole("button", { name: "Apply" }).dispatchEvent("click");
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await window.peep.send({ op: "state" })).voiceLanguage,
        ),
      )
      .toBe(mode);
  } finally {
    await app.close();
  }
});

test("reopening the composer clears old answers and keeps the draft", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--background"],
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel("Message").waitFor();
    await reminderWindow(app);
    await openComposer(app);
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => !w.webContents.getURL().includes("#"))
            ?.isVisible(),
        ),
      )
      .toBe(true);
    await app.evaluate(({ BrowserWindow }, url) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === url)!
        .webContents.send("review", {
          text: "",
          card: { message: "An earlier answer" },
        });
    }, page.url());
    await expect(page.getByText("An earlier answer")).toBeVisible();
    await page.getByLabel("Message").fill("My draft");
    await page.keyboard.press("Escape");
    await openComposer(app);
    await expect(page.getByText("An earlier answer")).toHaveCount(0);
    await expect(page.getByLabel("Message")).toHaveValue("My draft");
  } finally {
    await app.close();
  }
});

test("a new alert appears while an earlier alert is still open", async () => {
  const app = await electron.launch({
    args: [".", "--peep-test", "--background"],
  });
  try {
    const page = await app.firstWindow();
    const reminder = await reminderWindow(app);
    await openComposer(app);
    const suffix = Date.now();
    const first = "First alert " + suffix;
    const second = "Second alert " + suffix;
    for (const [label, seconds] of [
      [first, 4],
      [second, 6],
    ] as const) {
      const message = page.getByLabel("Message");
      await message.fill(`Remind me in ${seconds} seconds to ${label}`);
      await message.press("Enter");
      await page.getByRole("button", { name: "Schedule", exact: true }).click();
      await expect(page.getByText(/Scheduled ·/)).toBeVisible();
    }
    await page.keyboard.press("Escape");
    const card = (label: string) =>
      reminder.getByRole("alertdialog").filter({ hasText: label });
    await expect(card(first)).toBeVisible({ timeout: 8000 });
    await expect(card(second)).toBeVisible({ timeout: 8000 });
    await card(first).getByRole("button", { name: "Snooze 5 min" }).click();
    await expect(card(first)).toHaveCount(0);
    await expect(card(second)).toBeVisible();
    await card(second).getByRole("button", { name: "Done" }).click();
    await openComposer(app);
    await page.getByRole("button", { name: "Upcoming" }).click();
    const job = page.locator("article").filter({ hasText: first });
    await expect(job).toContainText("snoozed");
    await job.getByRole("button", { name: "Cancel alert" }).click();
  } finally {
    await app.close();
  }
});
