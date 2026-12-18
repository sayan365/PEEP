import "dotenv/config";
import { Assistant } from "../src/assistant";
import { Queue } from "../src/runtime";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
async function run() {
  const file = process.argv[2] || mkdtempSync(".test-life-") + "/queue.json";
  const a = new Assistant(new Queue(file));
  const m = a.mem();
  async function send(text: string) {
    const card = await a.run({ op: "submit", text });
    console.log(
      text,
      card.message,
      card.items,
      card.alerts?.length,
      card.elapsed,
    );
    return card;
  }
  if (process.argv[2]) {
    console.log(
      (await m.memories.list()).memories.map((f) => [
        f.text,
        f.source?.id,
        f.status,
      ]),
    );
    assert.equal((await send("What is a stack?")).alerts?.length, 0);
    const result = await send(
      "I'm heading out to buy groceries. What do I need?",
    );
    assert.match(JSON.stringify([result.items, result.message]), /milk/i);
    assert.match(result.alerts?.[0]?.note ?? "", /watch/i);
    const j = a.q.data.jobs[0];
    a.q.change(j, "delivered");
    assert.equal(
      (await send("What groceries should I buy?")).alerts?.length,
      0,
    );
    return;
  }
  try {
    for (const text of [
      "Mom asked me to buy milk, eggs and potatoes.",
      "Next time I talk about going to the market, remind me to pick up my repaired watch.",
    ]) {
      const card = await send(text);
      assert.ok(card.choices?.length);
      const saved = await a.run({ op: "choose", index: 0 });
      assert.ok(saved.source);
      assert.equal(
        (await m.sources.wait(saved.source, { timeoutMs: 90000 })).status,
        "learned",
      );
    }
    await a.refresh();
    assert.equal(
      spawnSync(process.execPath, ["--import", "tsx", "tests/live.ts", file], {
        stdio: "inherit",
      }).status,
      0,
    );
    a.q = new Queue(file);
    async function confirm(text: string) {
      const c = await send(text);
      assert.ok(c.choices?.length);
      const result = await a.run({ op: "choose", index: 0 });
      assert.ok(result.source);
      assert.equal(
        (await m.sources.wait(result.source, { timeoutMs: 90000 })).status,
        "learned",
      );
      await a.refresh();
      return result.source;
    }
    await confirm("Also add bread.");
    const list = await send("What did Mom ask me to buy?");
    assert.match(JSON.stringify([list.items, list.message]), /bread/i);
    const first = await confirm(
      "Team meeting tomorrow at 11 AM; remind me ten minutes before.",
    );
    console.log(
      "Meeting facts",
      (await m.memories.list()).memories
        .filter((f) => f.source?.id === first)
        .map((f) => f.text),
    );
    const conflict = await send("Add another meeting tomorrow at 11 AM.");
    assert.match(conflict.message, /conflict/i);
    assert.equal(a.q.data.jobs.length, 2);
    await a.run({ op: "choose", index: conflict.choices!.length - 1 });
    await confirm("Move my team meeting to 11:30 AM.");
    assert.equal(new Date(a.q.data.jobs[1].time!.event).getMinutes(), 30);
    assert.equal(a.q.data.history.length, 1);
    console.log("Append, conflict and move passed");
  } finally {
    for (const s of (await m.sources.list()).sources)
      await m.sources.delete(s.id);
  }
}
run().catch((e) => {
  console.error(
    e.name,
    e.name === "Notice" || e.constructor.name === "Notice"
      ? e.message
      : "Live check failed",
    e.status,
  );
  process.exitCode = 1;
});
