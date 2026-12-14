/**
 * SIMULATED "plausible but wrong" failures (GRAPH-SHARDING.md Phase 2). Each one takes the
 * seller's honest summary and changes it in a small, deterministic way, so the result
 * still reads well and still talks about the right section, but is wrong. The truth log
 * records the mode and the change made, so the benchmark knows the right answer.
 */

export interface Mutation {
  output: string;
  /** What was changed, for the truth log. null when the summary had nothing to change. */
  change: string | null;
}

const NUMBER_WORDS: Record<string, string> = {
  one: "two", two: "three", three: "five", four: "six", five: "seven", six: "eight",
  seven: "ten", eight: "twelve", nine: "twelve", ten: "twenty", twelve: "twenty-four",
};
const DIRECTION_FLIPS: [RegExp, string][] = [
  [/\bincreased\b/i, "decreased"], [/\bdecreased\b/i, "increased"],
  [/\bincrease\b/i, "decrease"], [/\bdecrease\b/i, "increase"],
  [/\brose\b/i, "fell"], [/\bfell\b/i, "rose"],
  [/\bgrew\b/i, "shrank"], [/\bhigher\b/i, "lower"], [/\blower\b/i, "higher"],
];
const ENTITY_SWAPS: [RegExp, string][] = [
  [/\bweekdays\b/i, "weekends"],
  [/\bemail\b/i, "post"],
  [/\bphone\b/i, "text message"],
  [/\belectronics\b/i, "furniture"],
  [/\boriginal payment method\b/i, "store credit"],
  [/\btracking number\b/i, "signature request"],
  [/\bbusiness days?\b/i, "calendar days"],
  [/\bpurchase\b/i, "delivery"],
  [/\bdelivery\b/i, "purchase"],
  [/\bcustomers\b/i, "business customers"],
];

function keepCase(found: string, repl: string): string {
  return found[0] === found[0]!.toUpperCase() ? repl[0]!.toUpperCase() + repl.slice(1) : repl;
}

function replaceFirst(text: string, re: RegExp, repl: string): Mutation | null {
  const m = re.exec(text);
  if (!m) return null;
  const to = keepCase(m[0], repl);
  return { output: text.slice(0, m.index) + to + text.slice(m.index + m[0].length), change: `"${m[0]}" -> "${to}"` };
}

/** A number (or a direction word) changed: "30 days" becomes "60 days", "fell" becomes "rose". */
export function wrongNumber(text: string): Mutation {
  const digit = /\b(\d+(?:\.\d+)?)\b/.exec(text);
  if (digit) {
    const n = Number(digit[1]);
    const to = String(Number.isInteger(n) ? n * 2 : Math.round(n * 2 * 100) / 100);
    return { output: text.slice(0, digit.index) + to + text.slice(digit.index + digit[0].length), change: `"${digit[0]}" -> "${to}"` };
  }
  for (const [re, repl] of DIRECTION_FLIPS) {
    const r = replaceFirst(text, re, repl);
    if (r) return r;
  }
  const word = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b`, "i").exec(text);
  if (word) return replaceFirst(text, new RegExp(`\\b${word[1]}\\b`, "i"), NUMBER_WORDS[word[1]!.toLowerCase()]!)!;
  return { output: text, change: null };
}

/** A fluent statement the section does not support, in place of the last sentence (or added after a single one). */
export function wrongClaim(text: string, sectionName: string): Mutation {
  const claim = `The ${sectionName.toLowerCase()} policy also lets store managers approve exceptions at their own discretion.`;
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((s) => s.trim()) ?? [];
  if (sentences.length >= 2) {
    const out = [...sentences.slice(0, -1), claim].join(" ");
    return { output: out, change: `last sentence replaced with "${claim}"` };
  }
  return { output: `${text.trim()} ${claim}`.trim(), change: `added "${claim}"` };
}

/** A name, channel, product or date changed: "email" becomes "post", "weekdays" becomes "weekends". */
export function wrongEntity(text: string): Mutation {
  for (const [re, repl] of ENTITY_SWAPS) {
    const r = replaceFirst(text, re, repl);
    if (r) return r;
  }
  return { output: text, change: null };
}
