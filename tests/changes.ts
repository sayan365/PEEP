import "dotenv/config";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
async function run() {
  const file = mkdtempSync(".test-change-") + "/queue.json";
  const m = new Assistant(new Queue(file)).mem();
  try {
    for (const input of [
      {
        text: "I promised Ravi I will bring him the library books tomorrow at 10 AM.",
      },
      {
        messages: [
          {
            role: "user" as const,
            content:
              "I now need to bring Ravi the library books on Monday at noon instead of tomorrow at 10 AM.",
          },
        ],
      },
    ]) {
      const s = await m.memories.add({ ...input, timezone: "Asia/Kolkata" });
      assert.equal(
        (await m.sources.wait(s.id, { timeoutMs: 90000 })).status,
        "learned",
      );
    }
    const r = await quickNote(
      new Assistant(new Queue(file)),
      "Hey Peep, what changed?",
    );
    console.log(r.answer);
    assert.ok(r.answer?.change?.source);
    assert.match(r.message, /Before .*10.*After .*Monday/i);
  } finally {
    for (const s of (await m.sources.list()).sources)
      await m.sources.delete(s.id);
  }
}
run().catch((e) => {
  console.error(e.name, e.status);
  process.exitCode = 1;
});
