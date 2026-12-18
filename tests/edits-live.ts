import "dotenv/config";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";
async function check() {
  const bot = new Assistant(new Queue(mkdtempSync(".test-edits-") + "/queue.json"));
  const memory = bot.mem();
  async function learn(id: string) {
    assert.equal((await memory.sources.wait(id, { timeoutMs: 90000 })).status, "learned");
  }
  try {
    const note = await quickNote(bot, "Remember to buy tea and two pears.");
    assert.ok(note.source);
    await learn(note.source);
    const listed = await quickNote(bot, "What do I need to buy?");
    assert.equal(listed.answer?.items?.length, 2);
    const change = await quickNote(bot, "Replace tea with coffee in that list.");
    console.log(change.card?.message ?? change.message);
    assert.ok(change.card?.choices?.includes("Correct"));
    assert.match(change.card!.message, /coffee/i);
    assert.match(change.card!.message, /two pears/i);
    const saved = await bot.run({ op: "choose", index: 0 });
    assert.ok(saved.source);
    await learn(saved.source);
    const stored = await memory.sources.text(saved.source);
    assert.match(stored, /coffee/i);
    assert.doesNotMatch(stored, /\btea\b/i);
    assert.match(stored, /two pears/i);
    assert.equal((await memory.sources.list()).sources.length, 1);
  } finally {
    for (const source of (await memory.sources.list()).sources) await memory.sources.delete(source.id);
  }
}
check().catch((e) => { console.error(e.name, e.message); process.exitCode = 1; });
