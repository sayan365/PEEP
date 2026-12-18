import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";
import { transcribe } from "../src/whisper";

async function check() {
  const output = execFileSync("out/PeepCapture.exe", ["--selftest"], {
    encoding: "utf8",
  });
  const line = output.trim().split(/\r?\n/).at(-1)!;
  const transcript = await transcribe(line.slice(4));
  assert.match(transcript.text, /^Remember to buy milk/i);
  assert.equal(transcript.uncertain, false);
  const bot = new Assistant(
    new Queue(mkdtempSync(".test-speech-") + "/queue.json"),
  );
  const mem = bot.mem();
  try {
    const reply = await quickNote(bot, transcript.text);
    assert.equal(reply.speak, "saved");
    const result = (await mem.sources.list()).sources;
    assert.equal(result.length, 1);
    assert.equal(
      (await mem.sources.wait(result[0].id, { timeoutMs: 90000 })).status,
      "learned",
    );
    assert.ok(
      (await mem.search("What should I purchase?")).some((f) =>
        /milk/i.test(f.text),
      ),
    );
    console.log("Synthetic speech to quick note, learning and recall passed");
  } finally {
    for (const source of (await mem.sources.list()).sources)
      await mem.sources.delete(source.id);
  }
}
check().catch((e) => {
  console.error(e.name, "Synthetic quick capture failed");
  process.exitCode = 1;
});
