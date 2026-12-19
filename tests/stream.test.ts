import test from "node:test";
import assert from "node:assert/strict";
import { removeRepeatedPhrases, VoiceStream } from "../src/voice-stream";
import { priceTotal } from "../src/price-total";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { quickNote } from "../src/quick-note";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function phrase(stream: VoiceStream, seconds = 7) {
  for (let i = 0; i < seconds * 25; i++) stream.push(Buffer.alloc(1280, 9));
  for (let i = 0; i < 13; i++) stream.push(Buffer.alloc(1280));
}

test("decoding starts before release and a hold over 30 seconds preserves all three prices", async () => {
  const parts = [
    "Can you calculate this?",
    "The soap is 20.",
    "The detergent costs 86.",
    "The oil is 50.",
    "Can you tell me the total?",
  ];
  let calls = 0;
  const previews: string[] = [];
  const stream = new VoiceStream(
    "auto",
    async () => ({
      text: parts[calls++],
      uncertain: false,
    }),
    (text) => previews.push(text),
  );
  phrase(stream);
  await Promise.resolve();
  assert.equal(calls, 1);
  for (let n = 1; n < parts.length; n++) phrase(stream);
  const result = await stream.finish(Buffer.alloc(0));
  assert.equal(result.text, parts.join(" "));
  assert.deepEqual(
    previews,
    parts.map((_, i) => parts.slice(0, i + 1).join(" ")),
  );
  const bot = new Assistant(
    new Queue(join(mkdtempSync(join(tmpdir(), "peep-prices-")), "queue.json")),
  );
  const answer = await quickNote(bot, result.text);
  assert.equal(answer.message, "Total 156 · 20 + 86 + 50");
  assert.equal(bot.q.data.jobs.length, 0);
});

test("forced windows merge overlap and missing chunks cannot silently authorize a partial result", async () => {
  const words = ["I need soap for 20", "soap for 20 and oil for 50"];
  const stream = new VoiceStream("en", async () => ({
    text: words.shift()!,
    uncertain: false,
  }));
  phrase(stream, 18);
  assert.deepEqual(await stream.finish(Buffer.alloc(0)), {
    text: "I need soap for 20 and oil for 50",
    uncertain: false,
  });
  let initial = true;
  const broken = new VoiceStream("en", async () => {
    if (initial) {
      initial = false;
      throw new Error("decode failed");
    }
    return { text: "only the tail", uncertain: false };
  });
  phrase(broken);
  phrase(broken);
  assert.equal((await broken.finish(Buffer.alloc(0))).uncertain, true);
});
test("complex pricing stays in language understanding", () => {
  assert.equal(
    priceTotal("Soap is 20, oil costs 50. What is the total after 10% off?"),
    undefined,
  );
  assert.equal(
    priceTotal("Soap is 20, oil costs 50. Remember the total"),
    undefined,
  );
  assert.equal(
    priceTotal("Soap is 20.50, oil is 50.25. What is the total?"),
    "Total 70.75 · 20.50 + 50.25",
  );
});

test("duplicate clauses in the microphone transcript are counted once", () => {
  const prices = "detergent 36 and oil 50 rupees";
  assert.equal(
    removeRepeatedPhrases(
      `Soap for Rs.20. ${prices} ${prices} What's the total?`,
    ),
    `Soap for Rs.20. ${prices} What's the total?`,
  );
  assert.equal(
    removeRepeatedPhrases("Soap is 20, detergent is 20, and oil is 50."),
    "Soap is 20, detergent is 20, and oil is 50.",
  );
});
