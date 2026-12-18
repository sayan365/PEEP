import "dotenv/config";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
async function run() {
  const a = new Assistant(
    new Queue(mkdtempSync(".test-chat-") + "/queue.json"),
  );
  for (const [question, pattern] of [
    ["Hey what is this?", /\?/],
    ["What is 347 plus 258?", /605/],
    ["What does map do in JavaScript?", /array/i],
    ["Can you give a tiny example of that?", /map/i],
  ] as const) {
    const r = await quickNote(a, question);
    console.log(question, r.message);
    assert.ok(r.answer && !r.source && !r.speak && r.message.length <= 200);
    assert.match(r.message, pattern);
  }
  assert.equal((await a.mem().sources.list()).sources.length, 0);
}
run().catch((e) => {
  console.error(e.name, e.status);
  process.exitCode = 1;
});
