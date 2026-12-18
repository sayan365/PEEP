import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import * as chrono from "chrono-node";
import { Notice } from "./memory";
import type { VoiceLanguage } from "./whisper";
import { normalizeVoiceTime } from "./voice-time";

export type Timing = {
  event: number;
  due: number;
  lead: number;
  zone: string;
  text: string;
};
export type Job = {
  id: string;
  rev: number;
  source: string;
  fact?: number;
  sync: string;
  time?: Timing;
  status:
    | "pending"
    | "showing"
    | "delivered"
    | "done"
    | "dismissed"
    | "canceled"
    | "snoozed";
  created: number;
  updated: number;
  delivered?: number;
};
export type State = {
  profile: string;
  shortcut: string;
  quick?: number;
  voiceLanguage?: VoiceLanguage;
  hindiScript?: "latin" | "native";
  spoken?: boolean;
  chime?: boolean;
  enabled: boolean;
  jobs: Job[];
  history: Job[];
};
export const active = (j: Job) => ["pending", "snoozed"].includes(j.status);
export const stamp = (n: number) =>
  new Date(n).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
export function schedule(
  input: string,
  now = Date.now(),
  prior?: Timing,
): Timing {
  const original = input;
  input = normalizeVoiceTime(input);
  const leadMatch = input.match(
    /\b(\d+|ten|five|fifteen|twenty|thirty|one|two)\s*(minutes?|mins?|hours?|hrs?)\s*(?:before|early|earlier)\b/i,
  );
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    five: 5,
    ten: 10,
    fifteen: 15,
    twenty: 20,
    thirty: 30,
  };
  const lead = leadMatch
    ? (words[leadMatch[1].toLowerCase()] ?? Number(leadMatch[1])) *
      (/^h/i.test(leadMatch[2]) ? 60 : 1)
    : (prior?.lead ?? (/\bmeeting\b/i.test(input) ? 10 : 0));
  const clean = input
    .replace(leadMatch?.[0] ?? "", "")
    .replace(/\bremind me\s*[.;]*$/i, "")
    .trim();
  const dates = chrono.en.parse(clean, new Date(now), { forwardDate: true });
  const d = dates[0];
  if (!d || dates.length !== 1 || d.end || !d.start.isCertain("hour"))
    throw new Notice(
      "Give one date and time with AM or PM, or try “Remind me in 5 minutes”.",
    );
  const relative = /\b(in|from now|later)\b/i.test(d.text);
  if (
    !relative &&
    !d.start.isCertain("meridiem") &&
    /\b(?:0?[1-9]|1[012])(?::\d\d)?\b/.test(d.text) &&
    !/\b(?:noon|midnight)\b/i.test(d.text) &&
    d.start.get("hour")! > 0 &&
    d.start.get("hour")! <= 12
  )
    throw new Notice("Please include AM or PM.");
  const date = d.date();
  if (!relative && !d.start.isCertain("day") && !d.start.isCertain("weekday")) {
    if (!prior)
      throw new Notice("Which day? Include today, tomorrow or a date.");
    const old = new Date(prior.event);
    date.setFullYear(old.getFullYear(), old.getMonth(), old.getDate());
  }
  const event = date.getTime(),
    due = event - lead * 60000;
  if (!Number.isFinite(due) || due <= now)
    throw new Notice(
      "The alert would be in the past. Choose a later time or a shorter lead.",
    );
  const text =
    prior?.text ??
    ((input === original ? clean : original)
      .replace(d.text, "")
      .replace(/^(?:add another|remind me|set a reminder|set a timer)\b/i, "")
      .replace(/\b(?:at|for)\s*$/i, "")
      .replace(/^[\s,;.]*to\b/i, "")
      .replace(/^[\s,;.]+|[\s,;.]+$/g, "")
      .trim() ||
      "Reminder");
  return {
    text,
    event,
    due,
    lead,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
export function describe(t: Timing) {
  return (
    t.text +
    " · " +
    stamp(t.event) +
    " · alert " +
    stamp(t.due) +
    " (" +
    t.zone +
    ")"
  );
}
export class Queue {
  data: State;
  constructor(
    public file: string,
    public now = Date.now,
  ) {
    this.data = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : {
          profile: randomUUID(),
          shortcut: "Ctrl+Shift+Space",
          enabled: true,
          jobs: [],
          history: [],
        };
    this.edit((s) => {
      for (const j of s.jobs) if (j.status === "showing") j.status = "pending";
    });
  }
  edit(update: (s: State) => void) {
    const draft = structuredClone(this.data);
    update(draft);
    writeFileSync(this.file + ".tmp", JSON.stringify(draft), { flush: true });
    renameSync(this.file + ".tmp", this.file);
    this.data = draft;
  }
  get(id: string, rev: number) {
    const j = this.data.jobs.find((x) => x.id === id && x.rev === rev);
    if (!j) throw new Notice("Reminder changed. Reopen Upcoming.");
    return j;
  }
  put(source: string, time?: Timing, old?: Job) {
    const now = this.now();
    if (old) this.get(old.id, old.rev);
    const job: Job = {
      id: old?.id ?? randomUUID(),
      rev: (old?.rev ?? 0) + 1,
      source,
      time,
      status: "pending",
      sync: source ? "reading" : "local only",
      created: old?.created ?? now,
      updated: now,
    };
    this.edit((s) => {
      if (old) {
        s.history.push({ ...old, status: "canceled" });
        s.jobs = s.jobs.filter((x) => x.id !== old.id);
      }
      s.jobs.push(job);
    });
    return job;
  }
  change(j: Job, status: Job["status"]) {
    this.get(j.id, j.rev);
    this.edit((s) => {
      const x = s.jobs.find((v) => v.id === j.id)!;
      x.rev++;
      x.updated = this.now();
      x.status = status;
      if (status === "delivered") x.delivered = x.updated;
      if (status === "snoozed" && x.time) x.time.due = x.updated + 300000;
    });
  }
  conflicts(t: Timing, old?: Job) {
    return this.data.jobs.filter(
      (j) => active(j) && j.id !== old?.id && j.time?.event === t.event,
    );
  }
  due() {
    return this.data.jobs.filter(
      (j) => active(j) && j.time && j.time.due <= this.now(),
    );
  }
}
export function candidates(jobs: Job[], sources: Set<string>) {
  return jobs.filter(
    (j) =>
      !j.time && j.sync === "learned" && active(j) && sources.has(j.source),
  );
}
