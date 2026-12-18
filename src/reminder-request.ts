const greeting = /^(?:(?:hey|peep|okay|ok)[,\s]+)*/i;

export function reminderOverview(input: string) {
  const text = input.replace(greeting, "");
  if (
    /^(?:can you (?:tell me )?)?how many (?:upcoming |active |pending )?(?:reminders?|alarms?|timers?)\b/i.test(
      text,
    )
  )
    return "count";
  if (
    /^(?:(?:can you )?(?:show|list|tell) me |list |what(?: are|'re)? |which |do i have any )(?:my |the |about my )?(?:upcoming |active |pending )?(?:reminders?|alarms?|timers?)\b/i.test(
      text,
    )
  )
    return "list";
}

export function reminderEdit(input: string) {
  const text = input
    .replace(greeting, "")
    .trim()
    .replace(/[?.!]+$/, "");
  const match = text.match(
    /^(?:(?:can|could|would) you\s+)?(?:just |please )*(reschedule|move|change|rename|update)\s+(.+)$/i,
  );
  if (!match) return;
  const [, verb, rest] = match;
  const boundary = /\s+(?:to|at)\s+/gi;
  const split = [...rest.matchAll(boundary)].find((part) =>
    /\b(?:reminder|alarm|timer|meeting|it|that|one)\b/i.test(
      rest.slice(0, part.index),
    ),
  );
  const subject = (split ? rest.slice(0, split.index) : rest).trim();
  if (!/\b(?:reminder|alarm|timer|meeting|it|that|one)\b/i.test(subject))
    return;
  const label = subject
    .replace(/^(?:(?:my|the|this|that|last|latest|recent|upcoming)\s+)+/i, "")
    .replace(/\b(?:reminders?|alarms?|timers?)\b/gi, " ")
    .replace(/^(?:\s*(?:for|about|called)\b)+/i, "")
    .trim();
  const value = split ? rest.slice(split.index + split[0].length).trim() : "";
  const title =
    /^(rename)$/i.test(verb) ||
    (/^(change|update)$/i.test(verb) &&
      !!value &&
      !/^(?:today|tomorrow|tonight|next\b|on\b|in\b|noon\b|midnight\b|after\b|before\b|\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.test(
        value,
      ) &&
      !/\b(?:a\.?m\.?|p\.?m\.?|minutes?|hours?)\b/i.test(value));
  return {
    label: /^(?:it|one|that)$/i.test(label) ? "" : label,
    pronoun: /^(?:it|that|that one|this one)$/i.test(subject),
    latest: /\b(?:last|latest|most recent)\b/i.test(subject),
    time:
      !title && value
        ? split?.[0].trim().toLowerCase() === "at"
          ? "at " + value
          : value
        : "",
    title: title ? value.replace(/^(?:for|about)\s+/i, "") : "",
  };
}

export function reminderLabelMatches(label: string, task: string) {
  const words = (text: string): string[] =>
    text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const sought = words(label).filter(
    (word) => !["a", "an", "the", "my", "for", "about"].includes(word),
  );
  const actual = words(task);
  return sought.length > 0 && sought.every((word) => actual.includes(word));
}
