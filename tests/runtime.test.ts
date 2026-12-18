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
  const card = await a.run({
    op: "submit",
    text: "Remind me in 5 minutes to stretch",
  });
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
test("quick reminder collects its purpose and schedules without a hidden review", async () => {
  const { q } = setup();
  q.edit((s) => (s.enabled = false));
  const a = new Assistant(q);
  const prompt = await quickNote(a, "Hey just remind me after five minutes");
  assert.match(prompt.message, /what should I remind you about/i);
  assert.equal(q.data.jobs.length, 0);
  const result = await quickNote(a, "I have to complete the demo video");
  assert.match(result.message, /Scheduled.*complete the demo video/i);
  assert.equal(q.data.jobs[0].time?.text, "complete the demo video");
  assert.equal(a.actions.length, 0);
});
test("quick reminder still asks for review when there is a time conflict", async () => {
  const { q } = setup();
  q.edit((s) => (s.enabled = false));
  const text = "Remind me tomorrow at 11 AM to finish the demo video";
  q.put("", schedule(text));
  const a = new Assistant(q);
  const result = await quickNote(a, text);
  assert.match(result.card?.message ?? "", /conflict/i);
  assert.equal(q.data.jobs.length, 1);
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
      briefing: async () => "",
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
import { cleanNote, simpleShopping } from "../src/notes";
import { shoppingQuestion } from "../src/assistant";
import { preview } from "../src/quick-note";
test("quick question combines displayed items and never asks to confirm an answer", async () => {
  const { q } = setup();
  const bot = new Assistant(q);
  bot.run = async (r) => {
    assert.equal(r.op, "submit");
    return { message: "Your shopping list", items: ["crayons", "paper"] };
  };
  const text = "Hey can you tell me quickly what I have to buy?";
  assert.ok(shoppingQuestion(text));
  assert.ok(
    !shoppingQuestion(
      "Please save this, I have to buy paper, tell me when I ask",
    ),
  );
  const response = await quickNote(bot, text);
  assert.ok(response.answer);
  assert.equal(response.card, undefined);
  assert.deepEqual(preview(response.answer, q.data.shortcut).items, [
    "crayons",
    "paper",
  ]);
  assert.equal(response.speak, undefined);
});
test("note extraction preserves quantities and rejects unspoken detail", () => {
  const text = "Hey, save this. I have to buy two notebooks and green pencils.";
  assert.equal(
    cleanNote(text, {
      kind: "shopping",
      parts: ["two notebooks", "green pencils"],
    }),
    "I need to buy two notebooks and green pencils.",
  );
  assert.equal(
    cleanNote(text, { kind: "shopping", parts: ["two notebooks", "milk"] }),
    undefined,
  );
  assert.equal(
    simpleShopping("Remember I have to buy a red folder."),
    "I need to buy a red folder.",
  );
  assert.equal(
    simpleShopping("Remember to buy tea, actually coffee instead."),
    undefined,
  );
  assert.equal(
    cleanNote("Hey save it", { kind: "task", parts: ["it"] }),
    undefined,
  );
});
test("a quick follow-up can supply a missing time and schedule immediately", async () => {
  const { q } = setup();
  const bot = new Assistant(q);
  q.edit((s) => (s.enabled = false));
  bot.waiting = { action: "call Sam", until: Date.now() + 60000 };
  const reply = await quickNote(bot, "In ten minutes.");
  assert.match(reply.message, /Scheduled.*call Sam/);
  assert.equal(q.data.jobs.length, 1);
});

import { readingClock, readingTime } from "../src/quick-note";
import { changeQuestion, latestChange } from "../src/changes";
test("reading pauses while hovering, resumes with grace and honors unused time", () => {
  const expired = readingClock(7000, 0);
  assert.equal(expired(6700, true), false);
  assert.equal(expired(50000, true), false);
  assert.equal(expired(60000, false), false);
  assert.equal(expired(62999, false), false);
  assert.equal(expired(63000, false), true);
  const early = readingClock(9000, 0);
  early(1000, true);
  early(4000, false);
  assert.equal(early(11999, false), false);
  assert.equal(early(12000, false), true);
  assert.equal(readingTime(preview({ message: "605" }, "")), 7000);
  assert.ok(
    readingTime(
      preview(
        {
          message: "",
          items: ["two apples", "three pears", "a blue book", "two pencils"],
        },
        "",
      ),
    ) > 7000,
  );
});
test("change answer ignores retired descriptions and unrelated replacements", async () => {
  assert.ok(changeQuestion("What was my previous shopping list?"));
  assert.ok(!changeQuestion("Remember what changed yesterday"));
  const row = {
    kind: "memory",
    change: "replaced",
    source: { id: "s" },
    was: "Buy apples",
    now: "Buy pears",
  };
  const m = {
    briefing: async () => "",
    changes: async ({ since }: { since: number }) =>
      since
        ? {
            changes: [
              { ...row, now: "Previously buy apples" },
              { ...row, was: "Old meeting", now: "New meeting" },
            ],
            more: false,
          }
        : { changes: [row], more: true, cursor: 1 },
  };
  const reply = await latestChange(m as any, "what changed on my list?");
  assert.match(reply.message, /Buy apples .*Buy pears/);
  assert.equal(reply.change?.source, "s");
});
test("shopping note retains who made the request", () => {
  assert.equal(
    cleanNote("Hey, Mom asked me to buy rice and tea. Save that.", {
      kind: "shopping",
      parts: ["rice", "tea"],
    }),
    "Mom asked me to buy rice and tea.",
  );
});

test("Bengali, Hindi and Hinglish times use the same schedule validation", () => {
  const date = (input: string) => new Date(schedule(input, start).event);
  for (const text of [
    "কাল সকাল দশটায় মনে করিয়ে দিও",
    "कल सुबह १० बजे याद दिलाना",
    "kal subah 10 baje yaad dilana",
  ]) {
    assert.equal(date(text).getTime(), new Date(2026, 11, 19, 10).getTime());
  }
  for (const text of [
    "পাঁচ মিনিট পরে মনে করিয়ে দিও",
    "पाँच मिनट बाद याद दिलाना",
    "5 minute baad yaad dilana",
  ]) {
    assert.equal(date(text).getTime(), start + 5 * 60000);
  }
  assert.throws(() => schedule("কাল দশটায় মনে করিয়ে দিও", start));
  assert.throws(() => schedule("আজ সকাল সাতটায় মনে করিয়ে দিও", start), /past/);
});
test("local speech confidence counts non-Latin letters and localized capture keeps meaning", () => {
  for (const text of ["দুইটা লেবু", "दो नींबू"]) {
    const output = JSON.stringify({
      transcription: [{ text, tokens: [{ text, p: 0.9 }] }],
    });
    assert.deepEqual(parseTranscript(output), { text, uncertain: false });
  }
  assert.equal(
    cleanNote("মনে রেখো আমাকে দুইটা লেবু কিনতে হবে", {
      kind: "shopping",
      parts: ["দুইটা লেবু"],
    }),
    "দুইটা লেবু কিনতে হবে।",
  );
});

test("reminder count reads active jobs, and named changes touch only the confirmed reminder", async () => {
  const { q } = setup();
  q.edit((state) => {
    state.enabled = false;
  });
  const a = new Assistant(q);
  const demo = q.put(
    "",
    schedule("Remind me tomorrow at 10 AM to finish the demo video"),
  );
  const other = q.put("", schedule("Remind me tomorrow at 11 AM to call Sam"));
  q.put("context");
  const count = await quickNote(a, "How many reminders do I have?");
  assert.match(count.message, /3 active reminders/);
  const review = await quickNote(
    a,
    "Can you reschedule the reminder for the demo video to tomorrow at 2 PM?",
  );
  assert.match(review.card?.message ?? "", /demo video/);
  assert.equal(q.get(demo.id, demo.rev).time?.event, demo.time?.event);
  await a.run({ op: "choose", index: 0 });
  assert.equal(q.get(other.id, other.rev).time?.event, other.time?.event);
  const rename = await quickNote(a, "Change the reminder to record the intro");
  assert.match(rename.card?.message ?? "", /record the intro/);
  await a.run({ op: "choose", index: 0 });
  assert.equal(
    q.data.jobs.find((job) => job.id === demo.id)?.time?.text,
    "record the intro",
  );
});
test("an unclear reminder change lists choices instead of guessing", async () => {
  const { q } = setup();
  const a = new Assistant(q);
  q.put("", schedule("Remind me tomorrow at 10 AM to finish the demo video"));
  q.put("", schedule("Remind me tomorrow at 11 AM to call Sam"));
  const wrong = await quickNote(
    a,
    "Move the reminder for cooking to tomorrow at 2 PM",
  );
  assert.match(wrong.message, /couldn’t find/i);
  const ambiguous = await quickNote(a, "Move the reminder to tomorrow at 2 PM");
  assert.match(ambiguous.card?.message ?? "", /which reminder/i);
  assert.equal(ambiguous.card?.choices?.length, 3);
  assert.equal(q.data.history.length, 0);
});
