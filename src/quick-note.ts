import type { Assistant, Card } from "./assistant";
import { shoppingQuestion } from "./assistant";
import { Notice } from "./memory";
import { randomUUID } from "node:crypto";
import { simpleShopping } from "./notes";

export function explicitNote(text: string) {
  const words = text
    .toLowerCase()
    .replace(/[.,!:;-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    /^(?:(?:hey )?peep )?(?:please )?(?:remember (?:to |that |my |this )|(?:save|take|make) (?:a |this )?note\b|(?:i (?:need|want|have) to )?(?:buy|pick up|purchase) )/i.test(
      words,
    ) &&
    !/\?|\b(?:remind|reminder|meeting|alarm|next time|whenever|instead|actually|forget|cancel|reschedule|add|append|update|also|another|replace|change|remove)\b/i.test(
      words,
    )
  );
}

export function saveProblem(error: unknown) {
  if (error instanceof Notice) return error.message;
  const status = (error as { status?: number })?.status;
  if (status === 401 || status === 403)
    return "Memory key rejected. Check Settings.";
  if (status === 429) return "Memory rate limit. Try again shortly.";
  if (status) return "Memory service returned " + status + ". Check Memories.";
  return "Connection interrupted. Check Memories before retrying.";
}

async function captureNote(bot: Assistant, text: string) {
  if (bot.busy || bot.actions.length)
    throw new Notice("Finish the open request first.");
  const mem = bot.mem();
  const externalId = "peep-" + randomUUID();
  bot.busy = true;
  try {
    await mem.briefing({ cue: text });
    // Recover a lost response by the same key, never by creating another note.
    const src = await mem.memories
      .add({ text, externalId, labels: { kind: "shopping" } })
      .catch(async (error) => {
        const existing = await mem.sources
          .get({ externalId })
          .catch(() => null);
        if (existing) return existing;
        throw error;
      });
    if (!src.id || src.status === "failed")
      throw new Notice("Learning failed. Check Memories.");
    bot.focusNote([src.id]);
    return { message: text, speak: "saved", source: src.id };
  } finally {
    bot.busy = false;
  }
}
export const closing = (s: string) =>
  /^(?:(?:ok(?:ay)?|done|bye|goodbye|thanks?|thank you|that['’]s all|never mind|cancel)[\s,.!?]*)+$/i.test(
    s.trim(),
  );

export async function quickNote(
  bot: Assistant,
  text: string,
): Promise<{
  message: string;
  speak?: string;
  card?: Card;
  answer?: Card;
  source?: string;
}> {
  if (closing(text)) {
    bot.previous = undefined;
    bot.waiting = undefined;
    return { message: "" };
  }
  const simple = simpleShopping(text);
  if (
    simple &&
    !(bot.waiting && bot.waiting.until > Date.now()) &&
    (explicitNote(text) || /^(?:মনে রেখো|याद रखो)[,।\s]/u.test(text)) &&
    !shoppingQuestion(text) &&
    !bot.q.data.jobs.some((j) => !j.time && j.status === "pending")
  ) {
    bot.waiting = undefined;
    bot.previous = undefined;
    return captureNote(bot, simple);
  }
  const card = await bot.run({ op: "submit", text }, true);
  const choice = card.choices?.[0];
  // Only an unambiguous new alarm may bypass the full review.
  if (
    choice === "Schedule" &&
    card.choices?.length === 2 &&
    !card.alerts?.length
  ) {
    const receipt = await bot.run({ op: "choose", index: 0 });
    return { message: receipt.message, answer: receipt };
  }
  // Edits, deletions and scheduling conflicts still need review.
  if (
    (choice === "Remember" || choice === "Arm reminder") &&
    !card.alerts?.length
  ) {
    const receipt = await bot.run({ op: "choose", index: 0 });
    if (receipt.source)
      return {
        message: receipt.savedNote ?? "Saved to Geniffy",
        speak: "saved",
        source: receipt.source,
      };
  }
  if (card.choices) return { message: "", card };
  return { message: card.message, answer: card };
}

export function readingTime(answer: ReturnType<typeof preview>) {
  const text = [answer.message, ...answer.items, answer.reminder ?? ""]
    .join(" ")
    .trim();
  return Math.min(
    24000,
    Math.max(
      7000,
      2500 + text.split(/\s+/).length * 350 + answer.items.length * 900,
    ),
  );
}

export function readingClock(duration: number, start: number) {
  let last = start,
    paused = false,
    remaining = duration;
  return (now: number, hover: boolean) => {
    if (!paused) remaining -= now - last;
    if (paused && !hover) remaining = Math.max(3000, remaining);
    paused = hover;
    last = now;
    return !paused && remaining <= 0;
  };
}

export function preview(card: Card, shortcut: string) {
  const items = [
    ...new Set((card.items ?? []).map((item) => item.trim()).filter(Boolean)),
  ];
  const count = items.length;
  const limit = card.alerts?.length ? 4 : 7;
  const cut = (text: string, n: number) =>
    text.length > n ? text.slice(0, n - 1).trimEnd() + "…" : text;
  const more =
    !!card.change ||
    count > limit ||
    items.some((i) => i.length > 34) ||
    card.message.length > 220 ||
    !!card.alerts?.length;
  const listTitle = /\p{Script=Bengali}/u.test(card.message)
    ? new Intl.NumberFormat("bn").format(count) + "টি জিনিস"
    : /\p{Script=Devanagari}/u.test(card.message)
      ? new Intl.NumberFormat("hi").format(count) + " चीज़ें"
      : count + " " + (count === 1 ? "item" : "items");
  return {
    message: count
      ? cut(card.listTitle ?? listTitle, 220)
      : cut(card.message, 220),
    items: items.slice(0, limit).map((i) => cut(i, 34)),
    reminder: card.alerts?.length ? cut(card.alerts[0].note, 105) : undefined,
    hint: more ? "Details · " + shortcut : undefined,
  };
}
