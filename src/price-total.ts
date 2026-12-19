// Keep straightforward price addition local. More involved requests go
// through the normal language model with the complete transcript.
export function priceTotal(text: string) {
  if (
    !/\b(?:what(?:'s| is)|tell me|calculate|give me|find) (?:the |my )?(?:grand )?total\b/i.test(
      text,
    )
  )
    return;
  if (
    /[+%*/=-]|\d,\d|\b(?:each|per|off|minus|discount|tax|times|double|half|dozen|save|remember|remind|forget|instead|except|yesterday|previous|also add|more|change|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand)\b/i.test(
      text,
    )
  )
    return;
  const prices = [
    ...text.matchAll(
      /\b(?:is|was|costs?|for|at)\s+([₹$£]?)\s*(\d{1,7}(?:\.\d{1,2})?)(?![\d\w]|\.\d)/gi,
    ),
  ];
  if (
    prices.length < 2 ||
    prices.length !== text.match(/\d+(?:\.\d+)?/g)?.length
  )
    return;
  const currencies = new Set(prices.map((match) => match[1]).filter(Boolean));
  if (currencies.size > 1) return;
  const amounts = prices.map((match) => match[2]);
  const cents = amounts.reduce(
    (sum, amount) => sum + Math.round(Number(amount) * 100),
    0,
  );
  const total = (cents / 100).toFixed(cents % 100 ? 2 : 0);
  return `Total ${[...currencies].join("")}${total} · ${amounts.join(" + ")}`;
}
