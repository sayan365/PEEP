import type { Assistant, Card } from "./assistant";
export const closing = (s: string) =>
  /^(?:(?:ok(?:ay)?|done|bye|goodbye|thanks?|thank you|that['’]s all|never mind|cancel)[\s,.!?]*)+$/i.test(
    s.trim(),
  );

export async function quickNote(
  bot: Assistant,
  text: string,
): Promise<{ message: string; speak?: string; card?: Card }> {
  if (closing(text)) return { message: "" };
  const card = await bot.run({ op: "submit", text });
  const choice = card.choices?.[0];
  // A deliberate press authorizes new notes. Edits, deletion and dates still need review.
  if (
    (choice === "Remember" || choice === "Arm reminder") &&
    !card.alerts?.length
  ) {
    const receipt = await bot.run({ op: "choose", index: 0 });
    if (receipt.source) return { message: "Saved to Geniffy", speak: "saved" };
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
