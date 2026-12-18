import { z } from "zod";

export const capture = z.object({
  kind: z.enum(["shopping", "task", "fact", "context"]),
  parts: z.array(z.string().min(1).max(1500)).min(1).max(30),
});
export type Note = z.infer<typeof capture>;
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

// Persist only passages attributable to this turn. Never import facts from
// the briefing into a newly captured note.
export function cleanNote(input: string, note: Note | null) {
  if (!note) return;
  const request = input.match(
    /\b((?:(?:my|our) )?[\p{L}'’-]+ (?:asked|told|reminded) me to (?:buy|get|pick up|purchase)\b[^.!?]+)/iu,
  );
  if (
    request &&
    ["shopping", "task"].includes(note.kind) &&
    !/(?:actually|instead|scratch that)/i.test(input)
  ) {
    return (
      request[1]
        .split(
          /[,;]?\s+(?:please |just )?(?:save|keep|tell me when|remind me when)\b/i,
        )[0]
        .trim() + "."
    );
  }
  const original = " " + normalize(input) + " ";
  const parts = note.parts.map((s) =>
    s
      .trim()
      .replace(/[.,;!?]+$/, "")
      .trim(),
  );
  if (
    parts.some(
      (s) => !normalize(s) || !original.includes(" " + normalize(s) + " "),
    )
  )
    return;
  if (
    parts.every((p) =>
      /^(it|this|that|something|these|those|save it|remember this)$/i.test(p),
    )
  )
    return;
  if (note.kind === "shopping") {
    if (
      !/\b(buy|purchase|pick up|get|groceries|shopping|kharid\w*|khareed\w*|kinte|kinbo)\b|কিন|বাজার|खरीद|लेना/i.test(
        input,
      )
    )
      return;
    if (/\p{Script=Bengali}/u.test(input))
      return new Intl.ListFormat("bn").format(parts) + " কিনতে হবে।";
    if (/\p{Script=Devanagari}/u.test(input))
      return new Intl.ListFormat("hi").format(parts) + " खरीदना है।";
    return (
      "I need to buy " +
      new Intl.ListFormat("en", { type: "conjunction" }).format(parts) +
      "."
    );
  }
  return parts.join(". ") + ".";
}

export function simpleShopping(text: string) {
  const spokenList = text.match(
    /^(?:মনে রেখো[,।\s]+আমাকে\s+(.+?)\s+কিনতে হবে|याद रखो[,।\s]+मुझे\s+(.+?)\s+खरीद(?:ना|नी|ने)\s+(?:है|हैं))[.!।]?$/u,
  );
  if (spokenList) {
    const items = spokenList[1] ?? spokenList[2];
    if (!/[?？।;]|আসলে|বদলে|কিন্তু|কিনতে হবে না|नहीं|मत|लेकिन|बजाय/u.test(items))
      return cleanNote(text, { kind: "shopping", parts: [items] });
  }
  const match = text.match(
    /^(?:(?:hey[, ]+)?peep[, ]+)?(?:please )?(?:remember[, ]+)?(?:(?:i (?:need|want|have) )?to )?(?:buy|purchase)\s+(.+?)\.?$/i,
  );
  if (
    !match ||
    /[!?;]|\b(?:actually|but|sorry|instead|never mind|when|then|save|remind|like|um|uh|don't|not|tell|ask|forget|except|wait)\b/i.test(
      match[1],
    )
  )
    return;
  return cleanNote(text, { kind: "shopping", parts: [match[1]] });
}
