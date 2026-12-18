// Normalize common spoken time phrases before sending them through the
// existing date parser, which still checks ambiguity and past times.
const numberWords = [
  "এক|एक|ek",
  "দুই|দু|दो|do",
  "তিন|तीन|teen",
  "চার|चार|chaar",
  "পাঁচ|पाँच|पांच|paanch",
  "ছয়|ছয়|छह|chhe",
  "সাত|सात|saat",
  "আট|आठ|aath",
  "নয়|নয়|नौ|nau",
  "দশ|दस|das",
  "এগারো|ग्यारह|gyarah",
  "বারো|बारह|barah",
];
const numbers = new Map(
  numberWords.flatMap((words, i) =>
    words.split("|").map((word) => [word, String(i + 1)] as const),
  ),
);
const number = "(\\d{1,2}|" + [...numbers.keys()].join("|") + ")";
const minute = "মিনিট|मिनट|minutes?|min";
const hour = "ঘণ্টা|ঘন্টা|घंटे|घंटा|ghante?|hours?";
const second = "সেকেন্ড|सेकंड|seconds?";
const daypart =
  "সকাল(?:ে)?|দুপুর(?:ে)?|বিকেল(?:ে)?|সন্ধ্যা(?:য়|য়)?|রাত(?:ে)?|सुबह|दोपहर|शाम|रात|subah|dopahar|shaam|raat";
const clock = new RegExp(
  `(?<![\\p{L}\\p{M}\\d])(?:${daypart})\\s+${number}(?::([0-5]\\d))?\\s*(?:টা(?:য়|য়|তে)?|बजे|baje)?(?![\\p{L}\\p{M}\\d])`,
  "giu",
);
const relative = new RegExp(
  `(?<![\\p{L}\\p{M}\\d])${number}\\s*(${minute}|${hour}|${second})\\s*(?:পরে|বাদে|बाद|baad)(?![\\p{L}\\p{M}])`,
  "giu",
);
const hourUnit = new RegExp(`^(?:${hour})$`, "i");
const secondUnit = new RegExp(`^(?:${second})$`, "i");

export function normalizeVoiceTime(input: string) {
  return input
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(relative, (_, amount: string, unit: string) => {
      const duration = numbers.get(amount.toLowerCase()) ?? amount;
      const units = hourUnit.test(unit)
        ? "hours"
        : secondUnit.test(unit)
          ? "seconds"
          : "minutes";
      return `in ${duration} ${units}`;
    })
    .replace(clock, (phrase, hourText: string, minutes?: string) => {
      const hourValue = Number(numbers.get(hourText.toLowerCase()) ?? hourText);
      if (hourValue < 1 || hourValue > 12) return phrase;
      const morning =
        /^(?:সকাল|सुबह|subah)/i.test(phrase) ||
        (hourValue === 12 && /^(?:রাত|रात|raat)/i.test(phrase));
      return `at ${hourValue}${minutes ? ":" + minutes : ""} ${morning ? "AM" : "PM"}`;
    })
    .replace(
      /(?<![\p{L}\p{M}])(?:আগামীকাল|কালকে|কাল|कल|kal)(?=\s+at\s+\d)/giu,
      "tomorrow",
    )
    .replace(/(?<![\p{L}\p{M}])(?:আজকে|আজ|आज|aaj)(?=\s+at\s+\d)/giu, "today");
}
