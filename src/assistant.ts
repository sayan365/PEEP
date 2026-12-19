import { z } from "zod";
import { Notice, space, fact, recall, type Fact } from "./memory";
import {
  Queue,
  schedule,
  describe,
  active,
  candidates,
  stamp,
  type Timing,
  type Job,
} from "./runtime";
import { decide } from "./ai";
import type { Source } from "geniffy";
import { randomUUID } from "node:crypto";
import { cleanNote } from "./notes";
import { changeQuestion, latestChange } from "./changes";
import { voiceLanguages } from "./whisper";
import { normalizeVoiceTime } from "./voice-time";
import { priceTotal } from "./price-total";
import {
  reminderOverview,
  reminderEdit,
  reminderLabelMatches,
} from "./reminder-request";
// Whisper can omit punctuation or transcribe "what I have to buy" verbatim.
export function shoppingQuestion(input: string) {
  if (
    /(?:কী|কি).{0,12}কিন|(?:क्या|kya).{0,20}(?:खरीद|kharid|khareed)/iu.test(
      input,
    ) &&
    !/মনে রেখো|মনে করিয়ে|মনে করিয়ে|যখন|যখনই|মুছে|বদলে|याद रख|याद दिला|हटा|बदल|yaad (?:rakh|dila)/iu.test(
      input,
    )
  )
    return true;
  return (
    /\b(?:what|which|tell me|read (?:me |out )?|show me|list my|do i (?:need|have)|can you (?:list|recall))\b/i.test(
      input,
    ) &&
    /\b(?:buy|shopping list|groceries|grocery list|purchase|pick up)\b/i.test(
      input,
    ) &&
    !/\b(?:remind me|next time|whenever|when I|forget|delete|remove|replace|add to|save|keep this|remember (?:to|that|this|i))\b/i.test(
      input,
    )
  );
}
export type Card = {
  listTitle?: string;
  change?: { at: string; source: string; title: string };
  savedNote?: string;
  message: string;
  items?: string[];
  facts?: Fact[];
  choices?: string[];
  source?: string;
  elapsed?: number;
  auto?: boolean;
  alerts?: { id: string; rev: number; note: string; why: string }[];
};
export const request = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("submit"),
    text: z.string().trim().min(1).max(1500),
  }),
  z.object({
    op: z.literal("choose"),
    index: z.number().int().min(0).max(100),
  }),
  z.object({
    op: z.literal("manage"),
    id: z.number().int().positive(),
    text: z.string().trim().min(1).max(1500).optional(),
  }),
  z.object({
    op: z.literal("job"),
    id: z.string().uuid(),
    rev: z.number().int(),
    action: z.enum([
      "done",
      "snoozed",
      "dismissed",
      "pending",
      "canceled",
      "delivered",
    ]),
  }),
  z.object({
    op: z.literal("settings"),
    enabled: z.boolean(),
    quick: z.number().int().min(0).max(12),
    voiceLanguage: z.enum(voiceLanguages).optional(),
    hindiScript: z.enum(["latin", "native"]).optional(),
    spoken: z.boolean(),
    chime: z.boolean(),
    shortcut: z
      .string()
      .regex(
        /^(Ctrl|Alt|Shift)(\+(Ctrl|Alt|Shift)){0,2}\+(Space|[A-Z0-9]|F[1-9])$/,
      ),
  }),
  z.object({ op: z.enum(["state", "list", "voice", "hide", "quitVoice"]) }),
  z.object({ op: z.literal("resize"), height: z.number().finite().positive() }),
]);
export type Request = z.infer<typeof request>;
type Action = () => Promise<Card>;
export class Assistant {
  reminderFocus?: { id: string; until: number; awaitingTime?: boolean };
  noteFocus?: { sources: string[]; until: number };
  previous?: { question: string; answer: string; until: number };
  waiting?: ({ action: string } | { timeRequest: string }) & { until: number };
  actions: Action[] = [];
  busy = false;
  constructor(public q: Queue) {}
  get connected() {
    return this.q.data.enabled && !!process.env.GENIFFY_API_KEY;
  }
  mem() {
    if (!this.q.data.enabled)
      throw new Notice("Memory is off. Enable it in Settings.");
    return space(this.q.data.profile);
  }
  ask(message: string, options: [string, Action][]): Card {
    this.actions = options.map((o) => o[1]);
    return { message, choices: [...options.map((o) => o[0]), "Cancel"] };
  }
  async run(r: Request, quickCapture = false): Promise<Card> {
    if (this.busy) throw new Notice("Still working. Please wait.");
    this.busy = true;
    try {
      if (r.op === "choose") {
        const fn = this.actions[r.index];
        this.actions = [];
        return fn ? await fn() : { message: "Canceled.", auto: true };
      }
      if (this.actions.length)
        throw new Notice("Resolve or cancel the pending choice first.");
      if (r.op === "manage") {
        const f = fact((await this.mem().memories.get(r.id)).memory);
        return this.modify(f, r.text);
      }
      if (r.op !== "submit") throw new Notice("Unsupported request.");
      const start = Date.now(),
        text = r.text;
      const total = priceTotal(text);
      if (total && !this.q.data.jobs.some((job) => !job.time && active(job))) {
        this.waiting = undefined;
        this.previous = {
          question: text,
          answer: total,
          until: start + 120000,
        };
        return { message: total };
      }
      const waiting = this.waiting;
      const previous = this.previous;
      this.previous = undefined;
      this.waiting = undefined;
      if (
        waiting &&
        "action" in waiting &&
        start < waiting.until &&
        /^(?:at |in |tomorrow\b|today\b|on |next |[0-9])/i.test(
          normalizeVoiceTime(text),
        )
      ) {
        try {
          return this.plan({ ...schedule(text), text: waiting.action });
        } catch (error) {
          if (error instanceof Notice) {
            this.waiting = waiting;
            return { message: error.message };
          }
          throw error;
        }
      }
      if (waiting && "timeRequest" in waiting && start < waiting.until) {
        const action = text
          .replace(
            /^(?:(?:it(?:'s| is) )?(?:about|for|to)|I (?:have|need|want) to)\s+/i,
            "",
          )
          .replace(/[.!।]+$/, "")
          .trim();
        if (
          action &&
          !/[?？]/u.test(text) &&
          !/^(?:what|when|where|why|how|can you|tell me|remember|save|remind me|cancel|move|actually|never mind)\b/i.test(
            text,
          ) &&
          !/^(?:yes|yeah|okay|ok|sure|no|it|that|this)$/i.test(action)
        ) {
          return this.plan({
            ...schedule(waiting.timeRequest, start),
            text: action,
          });
        }
      }
      if (changeQuestion(text)) return await latestChange(this.mem(), text);
      const overview = reminderOverview(text);
      if (overview) return this.reminders(overview);
      const edit = reminderEdit(text);
      if (
        edit &&
        (!edit.pronoun ||
          !this.noteFocus ||
          this.noteFocus.until <= start ||
          (this.reminderFocus?.until ?? 0) > this.noteFocus.until)
      )
        return this.editReminder(edit);
      if (
        this.reminderFocus?.until &&
        this.reminderFocus.until > start &&
        /^(?:at |in |tomorrow\b|today\b|on |next |after )/i.test(
          normalizeVoiceTime(text),
        )
      ) {
        const focused = this.timedJobs().find(
          (job) => job.id === this.reminderFocus?.id,
        );
        if (focused && this.reminderFocus.awaitingTime)
          return this.plan(schedule(text, start, focused.time), focused);
      }
      const localizedTime = normalizeVoiceTime(text) !== text;
      const timed =
        /\b(remind me|meeting|set a timer|alarm|reminder in)\b/i.test(text) &&
        !/\b(next time|whenever|when I|what|where|when is|forget|cancel|did I)\b/i.test(
          text,
        );
      const moving = /\b(move|reschedule|shift)\b/i.test(text);
      if (timed && !moving && /\bremind me\b/i.test(text)) {
        try {
          const timing = schedule(text, start);
          if (
            /^(?:(?:hey|peep|please|just|okay|ok|remind me|reminder|to|for|about)[\s,.]*)+$/i.test(
              timing.text,
            )
          ) {
            this.waiting = { timeRequest: text, until: start + 120000 };
            return {
              message:
                "What should I remind you about? Hold the shortcut and tell me.",
            };
          }
        } catch (error) {
          if (!(error instanceof Notice)) throw error;
        }
      }
      if (!this.connected || !process.env.OPENAI_API_KEY) {
        if (moving) return this.move(text);
        if (
          timed ||
          (localizedTime &&
            /মনে করিয়ে|মনে করিয়ে|याद दिला|yaad dila/i.test(text))
        )
          return this.plan(schedule(text));
        if (/^(remember|next time|whenever|when I)\b/i.test(text)) {
          const context = !/^remember/i.test(text);
          this.mem();
          return this.save(text, context);
        }
        this.mem();
        throw new Notice(
          "Set OPENAI_API_KEY in .env for language understanding.",
        );
      }
      const mem = this.mem();
      const shopping = shoppingQuestion(text);
      const { briefing, facts } = await recall(
        mem,
        shopping ? text + " (shopping list, items I still need to buy)" : text,
      );
      const current = facts.filter((f) => f.status === "current");
      const followNote =
        /\b(?:it|(?:this|that|the same|last) (?:note|list))\b/i.test(text) &&
        /\b(?:add|append|replace|change|correct|update|forget|remove)\b/i.test(
          text,
        );
      const recentSources =
        followNote && this.noteFocus && this.noteFocus.until > start
          ? this.noteFocus.sources
          : [];
      const referencedNote =
        recentSources.length === 1 &&
        current.some((f) => f.source === recentSources[0])
          ? await mem.sources.text(recentSources[0])
          : undefined;
      await this.refresh();
      const eligible = candidates(
        this.q.data.jobs,
        new Set(current.map((f) => f.source)),
      );
      const conditions = await Promise.all(
        eligible.map(async (j) => ({
          id: j.id,
          note: await mem.sources.text(j.source),
        })),
      );
      const p = await decide(
        text,
        briefing,
        current,
        conditions,
        shopping,
        previous && previous.until > start
          ? { question: previous.question, answer: previous.answer }
          : undefined,
        this.q.data.hindiScript ?? "latin",
        recentSources,
        referencedNote,
      );
      if (shopping && !["recall", "clarify"].includes(p.intent)) {
        throw new Notice(
          "I couldn't verify the list. Ask again or check Memories.",
        );
      }
      // A new spoken note sharing a topic is not consent to edit the old one.
      if (
        quickCapture &&
        p.intent === "append" &&
        !/\b(?:add|append|also|include|update|another|as well|too|same list)\b/i.test(
          text,
        )
      ) {
        p.intent = "remember";
        p.target = null;
      }
      const target = current.find((f) => f.id === p.target);
      const evidence = current.filter((f) => p.evidence.includes(f.id));
      let card: Card;
      if (followNote && p.intent === "remember")
        return {
          message:
            "Which note should I update? Name it or choose it in Memories.",
        };
      if (p.intent === "answer") {
        const reply = p.reply.trim() || "What would you like me to explain?";
        card = {
          message:
            reply.length > 200 ? reply.slice(0, 199).trimEnd() + "…" : reply,
        };
        this.previous = {
          question: text,
          answer: card.message,
          until: Date.now() + 120000,
        };
      } else if ((moving && timed) || p.intent === "move")
        card = this.move(text, target);
      else if (
        p.intent === "time" ||
        (timed &&
          /\b(in \d+ (seconds?|minutes?|hours?)|tomorrow|today|at \d+)\b/i.test(
            text,
          ) &&
          !["context", "forget", "correct"].includes(p.intent))
      ) {
        const action = cleanNote(text, p.note)?.replace(/\.$/, "");
        try {
          const timing = schedule(text);
          card = this.plan(
            action &&
              !/\b(?:at|today|tomorrow|before|minutes?|hours?|am|pm)\b/i.test(
                action,
              )
              ? { ...timing, text: action }
              : timing,
          );
        } catch (error) {
          if (!(error instanceof Notice) || !action) throw error;
          this.waiting = { action, until: start + 120000 };
          card = {
            message:
              "When should I remind you to " +
              action +
              "? Include the day and AM or PM, or say “in 10 minutes”.",
          };
        }
      } else if (["append", "correct", "forget"].includes(p.intent)) {
        if (recentSources.length > 1)
          throw new Notice(
            "That answer used several notes. Name the note or item you want to change.",
          );
        if (recentSources.length === 1 && target?.source !== recentSources[0])
          throw new Notice(
            "I couldn’t verify the note you meant. Name it or select it under Memories.",
          );
        if (!target || (p.intent !== "forget" && !p.replacement))
          throw new Notice("Which fact? Choose it in Memories.");
        const wholeNote =
          p.intent === "append" ||
          (p.intent === "correct" && /\blist\b/i.test(text));
        const original =
          wholeNote && target.source
            ? (referencedNote ?? (await mem.sources.text(target.source)))
            : undefined;
        card = this.modify(
          target,
          p.intent === "forget" ? undefined : p.replacement!,
          original,
        );
      } else if (p.intent === "remember" || p.intent === "context") {
        const cleaned = cleanNote(text, p.note);
        if (
          !cleaned ||
          !p.note ||
          (p.intent === "context") !== (p.note.kind === "context")
        )
          card = {
            message:
              "What exactly should I keep? Please repeat the key details.",
          };
        else card = this.save(cleaned, p.intent === "context", p.note.kind);
      } else if (p.intent === "recall" && !evidence.length)
        card = {
          message:
            "No matching learned facts found. Check Memories for sync status.",
        };
      else
        card = {
          message: p.reply || "What would you like to do?",
          items: p.items,
        };
      if (p.intent === "recall" && evidence.length)
        this.focusNote(evidence.map((f) => f.source));
      const alerts: NonNullable<Card["alerts"]> = [];
      if (["answer", "recall", "remember", "clarify"].includes(p.intent)) {
        for (const j of eligible) {
          const match = p.matches.find((m) => m.id === j.id && m.why.trim());
          if (!match || !active(this.q.get(j.id, j.rev))) continue;
          this.q.change(j, "showing");
          alerts.push({
            id: j.id,
            rev: j.rev + 1,
            note: conditions.find((c) => c.id === j.id)!.note,
            why: match.why,
          });
        }
      }
      return {
        ...card,
        elapsed: Date.now() - start,
        alerts,
        facts: target ? [target] : evidence,
      };
    } finally {
      this.busy = false;
    }
  }
  save(text: string, context: boolean, kind = context ? "context" : "fact") {
    return this.ask(
      (context
        ? "Remind only during a later PEEP conversation? "
        : "Remember this? ") + text,
      [
        [
          context ? "Arm reminder" : "Remember",
          async () => {
            const src = await this.mem().memories.add({
              text,
              labels: { kind },
              externalId: "peep-" + randomUUID(),
            });
            if (context) this.q.put(src.id);
            return { ...this.receipt(src), savedNote: text };
          },
        ],
      ],
    );
  }
  receipt(src: Source): Card {
    this.focusNote([src.id]);
    return {
      message: "Geniffy received the note. Check Memories for learning status.",
      source: src.id,
      auto: true,
    };
  }
  focusNote(sources: string[]) {
    this.noteFocus = {
      sources: [...new Set(sources.filter(Boolean))],
      until: Date.now() + 120_000,
    };
  }
  modify(f: Fact, text?: string, original?: string) {
    const linked = this.q.data.jobs.filter(
      (j) => j.source === f.source && !!f.source && j.status !== "canceled",
    );
    if (text && linked.some((j) => j.time))
      throw new Notice(
        "Use “Move my meeting to tomorrow at 11 AM” to update the schedule.",
      );
    return this.ask(
      (text
        ? "Replace " +
          (original ? "the entire note " : "") +
          "“" +
          (original || f.text) +
          "” with “" +
          text +
          "”?"
        : "Forget “" + f.text + "”?") +
        (linked.length ? " This cancels linked reminders." : ""),
      [
        [
          text ? "Correct" : "Forget",
          async () => {
            const m = this.mem();
            if (original && text && f.source && !linked.length) {
              const source = await m.sources.get(f.source);
              if (source.external_id?.startsWith("peep-")) {
                if ((await m.sources.text(f.source)) !== original)
                  throw new Notice(
                    "This note changed. Review the latest version first.",
                  );
                const saved = await m.memories.add({
                  text,
                  externalId: source.external_id,
                });
                return this.receipt(saved);
              }
            }
            if (!text) await m.memories.delete(f.id);
            const change = text ? await m.memories.correct(f.id, text) : null;
            for (const j of linked) {
              const live = this.q.data.jobs.find((x) => x.id === j.id)!;
              this.q.change(live, "canceled");
            }
            return change
              ? this.receipt(change.source)
              : {
                  message:
                    "Fact forgotten. The original source may still exist.",
                  auto: true,
                };
          },
        ],
      ],
    );
  }
  move(text: string, target?: Fact) {
    const jobs = this.timedJobs();
    const matches = jobs.filter(
      (j) => target?.source && j.source === target.source,
    );
    const list = matches.length === 1 ? matches : jobs;
    if (!list.length) throw new Notice("No pending timed reminder to move.");
    const choose = (j: Job) => this.plan(schedule(text, Date.now(), j.time), j);
    if (list.length === 1) return choose(list[0]);
    return this.ask(
      "Which reminder?",
      list.map((j) => [describe(j.time!), async () => choose(j)]),
    );
  }
  timedJobs() {
    return this.q.data.jobs.filter(
      (job): job is Job & { time: Timing } => !!job.time && active(job),
    );
  }
  reminders(overview: "count" | "list"): Card {
    const timed = this.timedJobs().sort((a, b) => a.time.due - b.time.due);
    const contextual = this.q.data.jobs.filter(
      (job) => !job.time && active(job),
    ).length;
    const total = timed.length + contextual;
    if (timed.length === 1)
      this.reminderFocus = { id: timed[0].id, until: Date.now() + 120_000 };
    const message = total
      ? `You have ${total} active ${total === 1 ? "reminder" : "reminders"}.` +
        (contextual
          ? ` ${timed.length} timed and ${contextual} triggered by conversation.`
          : "")
      : "You have no active reminders.";
    return {
      message,
      listTitle: message,
      items:
        overview === "list"
          ? [
              ...timed.map(
                (job) => `${job.time.text} · ${stamp(job.time.due)}`,
              ),
              ...(contextual
                ? [`${contextual} conversation-triggered · Upcoming`]
                : []),
            ]
          : undefined,
    };
  }
  async editReminder(
    edit: NonNullable<ReturnType<typeof reminderEdit>>,
  ): Promise<Card> {
    const jobs = this.timedJobs();
    if (!jobs.length)
      return { message: "You have no active timed reminders to change." };
    const focused =
      this.reminderFocus && this.reminderFocus.until > Date.now()
        ? jobs.find((job) => job.id === this.reminderFocus?.id)
        : undefined;
    const matches =
      edit.label && edit.label !== "meeting"
        ? jobs.filter((job) => reminderLabelMatches(edit.label, job.time.text))
        : edit.latest
          ? jobs
              .slice()
              .sort((a, b) => b.created - a.created)
              .slice(0, 1)
          : focused
            ? [focused]
            : jobs;
    if (!matches.length)
      return {
        message: `I couldn’t find an active reminder for “${edit.label}”. Ask what reminders you have.`,
      };
    const choose = async (job: (typeof jobs)[number]) => {
      this.q.get(job.id, job.rev);
      this.reminderFocus = { id: job.id, until: Date.now() + 120_000 };
      if (edit.title) return this.plan({ ...job.time, text: edit.title }, job);
      if (edit.time)
        return this.plan(schedule(edit.time, Date.now(), job.time), job);
      this.reminderFocus.awaitingTime = true;
      return {
        message: `When should I move “${job.time.text}” to? Include AM or PM.`,
      };
    };
    if (matches.length === 1) return choose(matches[0]);
    return this.ask(
      "Which reminder should I change?",
      matches
        .slice(0, 25)
        .map((job) => [describe(job.time), () => choose(job)]),
    );
  }
  plan(t: Timing, old?: Job): Card {
    const conflicts = this.q.conflicts(t, old);
    const options: [string, Action][] = [];
    if (!old)
      for (const other of conflicts)
        options.push([
          "Update " + other.time!.text,
          async () => this.commit(t, other),
        ]);
    options.push([
      old
        ? old.time?.text !== t.text
          ? "Update reminder"
          : "Move reminder"
        : conflicts.length
          ? "Add separately"
          : "Schedule",
      async () => this.commit(t, old),
    ]);
    if (t.lead)
      options.push([
        "At start instead",
        async () => this.plan({ ...t, lead: 0, due: t.event }, old),
      ]);
    return this.ask(
      (conflicts.length
        ? "Possible conflict with " +
          conflicts.map((x) => x.time!.text).join(", ") +
          ". "
        : "") +
        (old
          ? (old.time?.text !== t.text ? "Update " : "Move from ") +
            describe(old.time!) +
            " to "
          : "") +
        describe(t) +
        (!this.connected || (old && !old.source) ? " · local only" : ""),
      options,
    );
  }
  async commit(t: Timing, old?: Job): Promise<Card> {
    if (t.due <= Date.now())
      throw new Notice("Alert time passed. Choose a new time.");
    if (old) this.q.get(old.id, old.rev);
    let source = "";
    if (old?.source) {
      const mem = this.mem();
      const matches = (await mem.memories.list({ limit: 100 })).memories.filter(
        (m) => m.source?.id === old.source && m.status === "current",
      );
      const record = await mem.sources.get(old.source);
      if (record.external_id?.startsWith("peep-time-")) {
        source = (
          await mem.memories.add({
            text: describe(t),
            externalId: record.external_id,
          })
        ).id;
      } else if (matches.length === 1) {
        source = (await mem.memories.correct(matches[0].id, describe(t))).source
          .id;
      } else
        throw new Notice(
          "Cannot uniquely link a learned fact yet. Old reminder unchanged.",
        );
    } else if (!old && this.connected)
      source = (
        await this.mem().memories.add({
          text: describe(t),
          externalId: "peep-time-" + randomUUID(),
        })
      ).id;
    const job = this.q.put(source, t, old);
    this.reminderFocus = { id: job.id, until: Date.now() + 120_000 };
    return {
      message:
        "Scheduled · " +
        describe(t) +
        (source ? " · learning" : " · local only"),
      source,
      auto: true,
    };
  }
  async refresh() {
    if (!this.connected) return;
    const mem = this.mem();
    for (const j of this.q.data.jobs.filter(
      (j) => j.source && j.sync === "reading" && active(j),
    )) {
      const src = await mem.sources.get(j.source);
      if (src.status !== "reading")
        this.q.edit((s) => {
          const x = s.jobs.find((v) => v.id === j.id && v.source === j.source);
          if (x) x.sync = src.status;
        });
    }
  }
}
