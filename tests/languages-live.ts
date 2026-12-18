import "dotenv/config";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";

async function check() {
  const assistant = new Assistant(
    new Queue(mkdtempSync(".test-languages-") + "/queue.json"),
  );
  const memory = assistant.mem();
  try {
    for (const text of [
      "মনে রেখো, আমাকে দুইটা লেবু আর এক কেজি চাল কিনতে হবে।",
      "याद रखो, मुझे एक नीली नोटबुक खरीदनी है।",
    ]) {
      const result = await quickNote(assistant, text);
      console.log(result);
      assert.ok(result.source);
      assert.equal(
        (await memory.sources.wait(result.source, { timeoutMs: 90000 })).status,
        "learned",
      );
    }
    for (const text of [
      "আমাকে কী কী কিনতে হবে?",
      "मुझे क्या क्या खरीदना है?",
      "Peep, mujhe kya kya kharidna hai?",
    ]) {
      const result = await quickNote(assistant, text);
      console.log(result.message, result.answer?.items);
      assert.ok(!result.source && (result.answer?.items?.length ?? 0) >= 3);
      if (/\p{Script=Bengali}/u.test(text)) {
        assert.match(result.message, /\p{Script=Bengali}/u);
        assert.ok(
          result.answer?.items?.some((item) =>
            /\p{Script=Bengali}/u.test(item),
          ),
        );
      }
      if (/\p{Script=Devanagari}/u.test(text))
        assert.doesNotMatch(
          [result.message, ...result.answer!.items!].join(" "),
          /\p{Script=Devanagari}/u,
        );
    }
    for (const [text, action] of [
      ["কাল সকাল দশটায় রাহুলকে ফোন করার কথা মনে করিয়ে দিও।", /রাহুল/],
      ["कल शाम छह बजे मुझे माया को कॉल करने की याद दिलाना।", /माया/],
      ["Peep, 5 minute baad mujhe Priya ko call karna yaad dilana.", /Priya/i],
    ] as const) {
      const result = await quickNote(assistant, text);
      console.log(result.message);
      assert.match(result.message, /^Scheduled ·/);
      assert.match(result.message, action);
      assert.ok(
        assistant.q.data.jobs.some(
          (job) => job.time && action.test(job.time.text),
        ),
      );
    }
  } finally {
    for (const source of (await memory.sources.list()).sources)
      await memory.sources.delete(source.id);
  }
}
check().catch((e) => {
  console.error(e.name, e.status, e.message);
  process.exitCode = 1;
});
