import { test, expect } from "@playwright/test";
import { _electron as electron } from "playwright";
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
    await expect(page.getByText(label, { exact: true })).toBeVisible({
      timeout: 70000,
    });
    console.log("elapsed ms", Date.now() - start);
    await page.screenshot({ path: ".test-alert.png" });
    await page.getByText("Snooze 5 min").click({ timeout: 3000 });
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
    await expect.poll(() => app.windows().length).toBe(2);
    const quick = app.windows().find((p) => p.url().includes("#quick"))!;
    await expect
      .poll(() =>
        app.evaluate(({ globalShortcut }) =>
          globalShortcut.isRegistered("Ctrl+Space"),
        ),
      )
      .toBe(true);
    await expect(quick.getByText("Remember to buy milk")).toBeVisible({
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
