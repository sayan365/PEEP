import "dotenv/config";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { space, recall } from "../src/memory";
async function run() {
  const [profile, token, source] = process.argv.slice(2);
  if (!profile) {
    const id = randomUUID(),
      value = "Cobalt" + randomUUID().slice(0, 8);
    const mem = space(id);
    const added = await mem.memories.add(
      "The code name for my garden notebook is " + value + ".",
    );
    console.log("Saved synthetic source", added.id);
    try {
      const ready = await mem.sources.wait(added.id, { timeoutMs: 90000 });
      assert.equal(ready.status, "learned");
      console.log("Learned. Restarting client.");
      const child = spawnSync(
        process.execPath,
        ["--import", "tsx", "tests/proof.ts", id, value, added.id],
        { stdio: "inherit" },
      );
      assert.equal(child.status, 0);
    } finally {
      await mem.sources.delete(added.id);
    }
    return;
  }
  const cue = "What do I call my gardening journal?";
  const start = Date.now();
  const a = space(profile);
  await a.briefing({ cue });
  const match = (await a.search(cue)).find(
    (m) => m.source?.id === source && m.text.includes(token),
  );
  assert.ok(match);
  console.log("Fresh search matched fact", match.id, Date.now() - start, "ms");
  const b = await recall(space(randomUUID()), cue);
  assert.ok(!JSON.stringify(b).includes(token));
  console.log("Isolation passed");
  const change = await a.memories.correct(
    match.id,
    "My garden notebook is now called Jade" + token + ".",
  );
  try {
    assert.equal(
      (await a.sources.wait(change.source.id, { timeoutMs: 90000 })).status,
      "learned",
    );
    const updated = (await a.search(cue)).find(
      (m) => m.source?.id === change.source.id && m.text.includes("Jade"),
    );
    assert.ok(updated);
    await a.memories.delete(updated.id);
    assert.ok(!(await a.search(cue)).some((m) => m.id === updated.id));
    console.log("Correction and targeted forget passed");
  } finally {
    await a.sources.delete(change.source.id);
  }
}
run().catch((e) => {
  console.error(
    "Proof failed:",
    e.name,
    e.status ?? "",
    process.env.GENIFFY_API_KEY
      ? "Check account, learning and network."
      : "Missing GENIFFY_API_KEY",
  );
  process.exitCode = 1;
});
