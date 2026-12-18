import type { Change, Geniffy } from "geniffy";
import type { Card } from "./assistant";

export const changeQuestion = (text: string) =>
  /^(?:hey[ ,]+)?(?:peep[ ,]+)?(?:please |can you (?:tell me |show me )?)?(?:(?:what(?:'s| has)? changed|what did i change)(?: (?:recently|since last time|(?:on|in|with|about|to) (?:my |the )?(?:shopping list|groceries|plans?)))?|(?:show me |what was |tell me )(?:my |the )?(?:previous|old|last) (?:shopping )?list)[.?! ]*$/i.test(
    text,
  );

export async function latestChange(mem: Geniffy, cue: string): Promise<Card> {
  await mem.briefing({ cue });
  const shopping = /\b(list|groceries)\b/i.test(cue);
  let since = 0,
    latest: Change | undefined;
  // The API is oldest-first. Do not report a stale page as the latest.
  for (let page = 0; page < 10; page++) {
    const result = await mem.changes({ since, limit: 100 });
    for (const row of result.changes) {
      if (
        row.kind !== "memory" ||
        row.change !== "replaced" ||
        !row.was ||
        !row.now ||
        !row.source?.id
      )
        continue;
      // Some paired records describe the retired plan in the "now" field.
      if (
        /\b(?:had planned|previously|was going to|(?:now|been|was|is) (?:replaced|superseded))\b/i.test(
          row.now,
        )
      )
        continue;
      if (
        shopping &&
        !/\b(buy|purchase|shopping|groceries|pick up)\b/i.test(
          row.was + " " + row.now,
        )
      )
        continue;
      latest = row;
    }
    if (!result.more) {
      if (!latest?.source.id)
        return {
          message:
            "I found no matching replacement in Geniffy. I can’t reconstruct a previous list from separate notes.",
        };
      return {
        message: "Before · " + latest.was + " → After · " + latest.now,
        change: {
          at: latest.at,
          source: latest.source.id,
          title: latest.source.title || "Geniffy",
        },
      };
    }
    if (result.cursor <= since) break;
    since = result.cursor;
  }
  return { message: "I couldn’t verify the most recent change." };
}
