import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Queue, active, schedule, candidates } from "../src/runtime";
import { Assistant, request } from "../src/assistant";
import { proposal } from "../src/ai";
const start = new Date(2026, 11, 18, 8).getTime();
function setup() {
  let now = start;
  const file = join(mkdtempSync(join(tmpdir(), "peep-")), "queue.json");
  const open = () => new Queue(file, () => now);
  return { q: open(), open, advance: (ms: number) => (now += ms) };
}
test("time parsing, lead, date and ambiguity", () => {
  const t = schedule(
    "Team meeting tomorrow at 11 AM; remind me ten minutes before.",
    start,
  );
  assert.equal(t.event, new Date(2026, 11, 19, 11).getTime());
  assert.equal(t.event - t.due, 600000);
  assert.equal(
    schedule("Move it to 11:30 AM", start, t).event,
    t.event + 1800000,
  );
  assert.equal(schedule("Remind me in 60 seconds", start).due, start + 60000);
  for (const s of [
    "Meeting tomorrow at 11",
    "Meeting tomorrow",
    "Meeting at 2 PM",
    "Meeting today at 7 AM",
    "meeting today at 8:05 AM",
  ])
    assert.throws(() => schedule(s, start));
});
test("same time conflict has no effect until confirmation, stale revision rejected", () => {
  const { q, advance } = setup();
  const t = schedule("Meeting tomorrow at 11 AM", start);
  const old = q.put("a", t);
  const a = new Assistant(q);
  assert.match(a.plan(t).message, /conflict/);
  assert.equal(q.data.jobs.length, 1);
  const updated = q.put("b", schedule("move to 11:30 AM", start, t), old);
  assert.throws(() => q.change(old, "done"));
  assert.equal(q.data.history[0].status, "canceled");
  advance(t.due - start);
  assert.equal(q.due().length, 0);
  advance(1800000);
  assert.deepEqual(q.due(), [updated]);
});
test("10 restart cycles, late recovery, snooze and completion", () => {
  for (let i = 0; i < 10; i++) {
    const { q, open, advance } = setup();
    const j = q.put("", schedule("remind me in 1 minute", start));
    advance(70000);
    const fresh = open();
    assert.equal(fresh.data.profile, q.data.profile);
    assert.deepEqual(fresh.due(), [j]);
    fresh.change(j, "showing");
    assert.equal(fresh.due().length, 0);
    fresh.change(fresh.data.jobs[0], "delivered");
    const restart = open();
    assert.equal(restart.due().length, 0);
    restart.change(restart.data.jobs[0], "snoozed");
    advance(299999);
    assert.equal(restart.due().length, 0);
    advance(1);
    assert.equal(restart.due().length, 1);
    restart.change(restart.due()[0], "done");
    assert.equal(open().due().length, 0);
  }
});
test("unacknowledged attempts replay, dismissal persists", () => {
  const { q, open, advance } = setup();
  q.put("", schedule("remind me in 1 minute", start));
  advance(60000);
  q.change(q.due()[0], "showing");
  const fresh = open();
  fresh.change(fresh.due()[0], "dismissed");
  assert.equal(open().due().length, 0);
});
test("context needs learned matching source, never fires after delivery", () => {
  const { q, open } = setup();
  const j = q.put("remote");
  const found = new Set(["remote"]);
  assert.deepEqual(candidates(q.data.jobs, found), []);
  q.edit((s) => {
    s.jobs[0].sync = "learned";
  });
  assert.deepEqual(candidates(q.data.jobs, new Set(["other"])), []);
  assert.equal(candidates(q.data.jobs, found).length, 1);
  q.change(j, "delivered");
  assert.deepEqual(candidates(open().data.jobs, found), []);
  assert.ok(!active(open().data.jobs[0]));
  assert.ok(!JSON.stringify(q.data).includes("condition"));
});
test("memory off cannot recall and still schedules after explicit choice", async () => {
  const { q } = setup();
  q.edit((s) => (s.enabled = false));
  const a = new Assistant(q);
  await assert.rejects(
    a.run({ op: "submit", text: "Where is the list?" }),
    /off/,
  );
  const card = await a.run({ op: "submit", text: "Remind me in 5 minutes" });
  assert.match(card.message, /local only/);
  assert.equal(q.data.jobs.length, 0);
  await a.run({ op: "choose", index: 0 });
  assert.equal(q.data.jobs[0].source, "");
});
test("invalid IPC, untrusted model output, profile separation", () => {
  assert.notEqual(setup().q.data.profile, setup().q.data.profile);
  for (const payload of [
    { op: "shell" },
    { op: "submit", text: " " },
    { op: "job", action: "delete" },
    { op: "settings", enabled: true, shortcut: "A" },
  ])
    assert.equal(request.safeParse(payload).success, false);
  assert.throws(() => proposal.parse({ intent: "execute" }));
  assert.throws(() =>
    proposal.parse({ intent: "correct", target: "source:2" }),
  );
});
import { closing, quickNote } from "../src/quick-note";
test("voice sign-off dismisses without creating an action", async () => {
  const { q } = setup();
  const bot = new Assistant(q);
  assert.ok(closing("Okay done, bye."));
  assert.ok(!closing("Remember to buy milk."));
  assert.deepEqual(await quickNote(bot, "Okay, done."), { message: "" });
  assert.equal(bot.actions.length, 0);
  assert.equal(q.data.jobs.length, 0);
});
test("hold to talk keeps changes and timed reminders behind review", async () => {
  const { q } = setup();
  q.edit((s) => (s.enabled = false));
  const a = new Assistant(q);
  const result = await quickNote(a, "Remind me in five minutes");
  assert.equal(result.card?.choices?.[0], "Schedule");
  assert.equal(q.data.jobs.length, 0);
});
import { parseTranscript, wav } from "../src/whisper";
test("local speech input has 16 kHz mono PCM and preserves the last sample", () => {
  const raw = Buffer.from([1, 2, 3, 4]);
  const data = wav(raw);
  assert.equal(data.readUInt32LE(24), 16000);
  assert.equal(data.readUInt16LE(22), 1);
  assert.equal(data.readUInt32LE(40), data.length - 44);
  assert.deepEqual(data.subarray(3244, 3248), raw);
  assert.throws(() => wav(Buffer.alloc(1)));
});
test("uncertain speech cannot auto-save and empty output is rejected", () => {
  const output = (p: number) =>
    JSON.stringify({
      transcription: [
        {
          text: " hello",
          tokens: [
            { text: "[_TT_0]", p: 0 },
            { text: " hello", p },
          ],
        },
      ],
    });
  assert.equal(parseTranscript(output(0.05)).uncertain, true);
  assert.deepEqual(parseTranscript(output(0.98)), {
    text: "hello",
    uncertain: false,
  });
  assert.throws(() => parseTranscript('{"transcription":[]}'));
});
import { explicitNote, saveProblem } from "../src/quick-note";
test("new spoken shopping notes stay separate despite punctuation", () => {
  for (const line of [
    "Remember, to buy a yellow umbrella and a red folder.",
    "Buy a red folder.",
    "I need to buy a yellow umbrella.",
  ])
    assert.equal(explicitNote(line), true);
  for (const line of [
    "Also add a folder",
    "Remember to add bread to my list",
    "Buy another notebook too",
  ])
    assert.equal(explicitNote(line), false);
});
test("explicit voice notes skip model routing but edits and timers do not", () => {
  assert.equal(
    explicitNote("Remember to buy a blue notebook and a green pencil."),
    true,
  );
  for (const utterance of [
    "Remember to remind me tomorrow",
    "Remember my meeting at 3 PM",
    "Did you remember to buy milk?",
    "Actually change the list",
  ]) {
    assert.equal(explicitNote(utterance), false);
  }
  assert.match(saveProblem({ status: 429 }), /rate limit/);
});
test("a lost source receipt reuses the same external id without repeating the write", async () => {
  const { q } = setup();
  const bot = new Assistant(q);
  let attempts = 0,
    key = "";
  bot.mem = () =>
    ({
      memories: {
        add: async ({ externalId }: { externalId: string }) => {
          attempts++;
          key = externalId;
          throw new Error("timeout");
        },
      },
      sources: {
        get: async ({ externalId }: { externalId: string }) => {
          assert.equal(externalId, key);
          return { id: "test", status: "reading" };
        },
      },
    }) as unknown as ReturnType<Assistant["mem"]>;
  assert.equal(
    (await quickNote(bot, "Remember to buy apples.")).source,
    "test",
  );
  assert.equal(attempts, 1);
  assert.equal(bot.busy, false);
});
