import "dotenv/config";
import { Assistant } from "../src/assistant";
import { quickNote, preview } from "../src/quick-note";
import { Queue } from "../src/runtime";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
async function run() {
  const file = mkdtempSync(".test-natural-") + "/queue.json";
  const a = new Assistant(new Queue(file));
  const m = a.mem();
  try {
    for (const text of [
      "Hey, can you just save this for me? Um, I have to buy two lemons and a bag of rice. Please keep it saved so when I ask, tell me.",
      "Hey just save it. I have to buy a green bottle and three oranges.",
      "Please keep this saved. I have to call Sam about the school trip.",
    ]) {
      const r = await quickNote(a, text);
      console.log(r.message, r.card?.message);
      assert.ok(r.source);
      const stored = await m.sources.text(r.source);
      console.log("Stored", stored);
      assert.doesNotMatch(stored, /Hey|just save|please|when I ask|um,/i);
      assert.equal(
        (await m.sources.wait(r.source, { timeoutMs: 90000 })).status,
        "learned",
      );
    }
    const b = new Assistant(new Queue(file));
    const result = await quickNote(
      b,
      "Hey, can you tell me quickly what I have to buy?",
    );
    assert.ok(result.answer);
    const mini = preview(result.answer, b.q.data.shortcut);
    console.log(mini);
    for (const item of ["lemon", "rice", "bottle", "orange"])
      assert.ok(mini.items.some((i) => i.includes(item)));
    assert.equal((await m.sources.list()).sources.length, 3);
    const task = await quickNote(
      b,
      "Hey, can you just remind me to call the dentist?",
    );
    console.log(task.message);
    assert.ok(b.waiting);
    const reply = await quickNote(b, "In ten minutes.");
    console.log(reply.card?.message);
    assert.match(reply.card?.message ?? "", /dentist/i);
    assert.equal(b.q.data.jobs.length, 0);
  } finally {
    for (const src of (await m.sources.list()).sources)
      await m.sources.delete(src.id);
  }
}
run().catch((e) => {
  console.error(
    e.constructor.name,
    e.status,
    e.constructor.name === "Notice" ? e.message : "Natural capture test failed",
  );
  process.exitCode = 1;
});
