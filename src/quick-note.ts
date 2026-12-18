import type { Assistant, Card } from "./assistant";
import { Notice } from "./memory";
import { randomUUID } from "node:crypto";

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
    // Recover a lost response by the same key, never by creating another note.
    const src = await mem.memories
      .add({ text, externalId })
      .catch(async (error) => {
        const existing = await mem.sources
          .get({ externalId })
          .catch(() => null);
        if (existing) return existing;
        throw error;
      });
    if (!src.id || src.status === "failed")
      throw new Notice("Learning failed. Check Memories.");
    return { message: "Saved to Geniffy", speak: "saved", source: src.id };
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
): Promise<{ message: string; speak?: string; card?: Card; source?: string }> {
  if (closing(text)) return { message: "" };
  if (
    explicitNote(text) &&
    !bot.q.data.jobs.some((j) => !j.time && j.status === "pending")
  )
    return captureNote(bot, text);
  const card = await bot.run({ op: "submit", text }, true);
  const choice = card.choices?.[0];
  // A deliberate press authorizes new notes. Edits, deletion and dates still need review.
  if (
    (choice === "Remember" || choice === "Arm reminder") &&
    !card.alerts?.length
  ) {
    const receipt = await bot.run({ op: "choose", index: 0 });
    if (receipt.source)
      return {
        message: "Saved to Geniffy",
        speak: "saved",
        source: receipt.source,
      };
  }
  if (
    card.choices ||
    card.alerts?.length ||
    card.items?.length ||
    card.message.length > 110
  )
    return { message: "", card };
  return { message: card.message };
}
