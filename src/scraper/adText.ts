// An ad's own words, safe to show on our public API: the description without contacts,
// links or the source site's name, and the sentences about the renting conditions.
/** What the ad says about each condition, quoted; null when it doesn't mention it. */
export type Conditions = {
  children: string[] | null;
  pets: string[] | null;
  deposit: string[] | null;
  term: string[] | null;
};

const MAX_DESCRIPTION = 3000;
const MAX_QUOTE = 200;

/** Up to 3 separators between two digits of a phone number, on the same line. */
const SEP = String.raw`[ \t\u00a0.,\-–—()/_*·:]{0,3}`;
const digits = (n: string) => `(?:${SEP}\\d)${n}`;
const PHONES = [
  // International: +373 69 123 456, 00373..., +40 ...
  new RegExp(`(?:\\+|(?<!\\d)00)${SEP}[1-9]${digits("{7,13}")}(?!\\d)`, "g"),
  // Moldova: (373) 069 123 456, 69-12-34-56, 022 12 34 56.
  new RegExp(`(?<!\\d)\\(?(?:373${SEP})?(?:0${SEP})?[67]${digits("{7}")}(?!\\d)`, "g"),
  new RegExp(`(?<!\\d)\\(?(?:373${SEP})?(?:0${SEP}2|22)${digits("{6,7}")}(?!\\d)`, "g"),
  // Any number right after "tel", "viber", ...
  new RegExp(`(?<=(?:tel|telefon|phone|viber|whats\\s?app|telegram|тел|телефон|вайбер|ватсап|телеграм)[\\s.:\\-–]{0,4})\\+?\\d${digits("{4,}")}`, "giu"),
  /\d{7,}/g,
];
const LINKS = [
  /\S+@\S+\.\p{L}{2,}/gu,
  /(?:https?:\/\/|www\.)\S+/gi,
  /(?<![\p{L}\d])[a-z\d][a-z\d.-]*\.(?:md|com|ru|ro|net|org|me|info|app|link|eu)(?![\p{L}\d])(?:\/\S*)?/giu,
  /(?<!\S)@\w{3,}/g,
];
/** The source's name; 999 stays when it is a price. */
const SOURCE = /simpals\p{L}*|(?<![\d€$])999(?!\d)(?!\s*(?:€|\$|eur|usd|mdl|lei|евро|лей|доллар))(?:\s*md(?!\p{L}))?/giu;
const DATE = /(?<!\d)[0-3]?\d[./-][01]?\d[./-]20[23]\d(?!\d)/g;

/** The text without phone numbers, emails, links, @handles and the source site's name. */
export function publicText(raw: string): string {
  let s = raw.normalize("NFKC").replace(/<[^>]*>/g, "\n").replace(/[\u200b-\u200d\u2060\ufe0f\u20e3]/g, "");
  for (const x of LINKS) s = s.replace(x, "");
  // A date has as many digits as a phone number ("liber din 12.01.2027"): set it aside.
  const dates: string[] = [];
  s = s.replace(DATE, (d) => `\ue000${String.fromCharCode(0xe100 + dates.push(d) - 1)}`);
  for (const x of PHONES) s = s.replace(x, "");
  s = s.replace(SOURCE, "");
  s = s.replace(/\ue000(.)/gu, (_, c: string) => dates[c.charCodeAt(0) - 0xe100] ?? "");
  return s.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
}

const START = String.raw`(?<!\p{L})`;
const TOPICS: Record<keyof Conditions, RegExp> = {
  children: new RegExp(`${START}(?:copii|copil|дет(?:и|ей|ям|ьми|ях|ок|ками)(?!\\p{L})|реб[её]н)`, "iu"),
  pets: new RegExp(`${START}(?:animal|c[aâî]in[ei]|pisic|животн|питом|собак|кошк|кот(?:а|ы|ов|ом|ами)?(?!\\p{L}))`, "iu"),
  deposit: new RegExp(
    `${START}(?:gaj|garan[tțţ]i|depozit|avans|залог|депозит|предоплат|гаранти(?:я|и|ю|йн\\p{L}+)(?!\\p{L})|(?:prima|ultima) (?:[sșş]i|lun)|(?:перв|последн)\\p{L}+ (?:и|месяц))`, "iu"),
  term: new RegExp(
    `${START}(?:termen|perioad|durat|contract|срок|долгосроч|краткосроч|длительн|договор(?!\\p{L}*[её]нн)|minim\\p{L}*[^.,\\n]{0,15}(?:lun|an(?!\\p{L}))|(?:минимум|от|на)[^.,\\n]{0,12}(?:месяц|год|полгода)|до (?:весны|лета|осени|зимы))|(?<!\\d)\\d+\\s*luni(?!\\p{L})`, "iu"),
};
/** A playground, a kindergarten or a kids' room says nothing about who may rent. */
const NOT_CHILDREN = /(?:joac[aă]|gr[aă]dini[tțţ]\p{L}*|camer\p{L}*|dormitor\p{L}*)(?: (?:pentru|de|a|al))? copi\p{L}*|площадк\p{L}* для детей|комнат\p{L}* для детей/giu;

/** The sentence, cut around the match when somebody wrote the whole ad as one. */
function quote(sentence: string, at: number): string {
  if (sentence.length <= MAX_QUOTE) return sentence;
  const from = Math.max(0, Math.min(at - MAX_QUOTE / 2, sentence.length - MAX_QUOTE));
  const cut = sentence.slice(from, from + MAX_QUOTE).trim();
  return `${from > 0 ? "…" : ""}${cut}${from + MAX_QUOTE < sentence.length ? "…" : ""}`;
}

/** Quotes, not yes/no: "fără animale mari" or "copii după discuție" need a reader. */
export function conditionsIn(text: string): Conditions {
  const sentences = text.split(/\n|(?<=[.!?;])\s+/).map((s) => s.trim()).filter(Boolean);
  const about = (topic: keyof Conditions) => {
    const found = new Set<string>();
    for (const s of sentences) {
      const seen = topic === "children" ? s.replace(NOT_CHILDREN, (m) => " ".repeat(m.length)) : s;
      const at = seen.search(TOPICS[topic]);
      if (at !== -1) found.add(quote(s, at));
    }
    return found.size ? [...found] : null;
  };
  return { children: about("children"), pets: about("pets"), deposit: about("deposit"), term: about("term") };
}

/** Fields the owner filled in on the form, one "Title: value" per line. */
function formFields(a: any): string {
  const controls = (Array.isArray(a?.groups) ? a.groups : []).flatMap((g: any) => g?.controls ?? []);
  return controls
    .map((c: any) => ({ title: c?.title, value: c?.feature?.value?.translated }))
    .filter((c: any) => typeof c.title === "string" && typeof c.value === "string")
    .map((c: any) => `${c.title}: ${c.value}`)
    .join("\n");
}

/**
 * The page streams a long text apart from the ad, which then only holds "$87"; the text is in
 * the row "87:T<length in bytes, hex>,<text>". Null when the row isn't there.
 */
function streamedText(ref: string, html: string): string | null {
  let stream = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { stream += JSON.parse(m[1]!); } catch { /* not a text chunk */ }
  }
  // Rows end with a newline, except texts, which end after their length.
  const bytes = Buffer.from(stream, "utf8");
  for (let at = 0; at < bytes.length;) {
    const head = /^([\da-f]*):T([\da-f]+),/.exec(bytes.toString("latin1", at, at + 40));
    if (head) {
      const start = at + head[0].length;
      at = start + Number.parseInt(head[2]!, 16);
      if (head[1] === ref.slice(1)) return bytes.toString("utf8", start, at);
    } else {
      const end = bytes.indexOf(10, at);
      if (end === -1) return null;
      at = end + 1;
    }
  }
  return null;
}

/** The description in every language it has, each different text once. */
function fullDescription(a: any, html: string): string {
  const v = a?.body?.value;
  const values = typeof v === "string" ? [v] : Object.values(v ?? {}).filter((x): x is string => typeof x === "string");
  const texts = values.map((x) => (/^\$[\da-f]+$/.test(x) ? streamedText(x, html) : x)).filter((x) => x !== null);
  return [...new Set(texts.map((x) => x.trim()))].join("\n");
}

/** Description (null when the ad has none) and conditions of a 999.md adView object; html is the page it came from. */
export function adText(a: any, html = ""): { description: string | null; conditions: Conditions } {
  const text = publicText(fullDescription(a, html));
  return {
    description: text === "" ? null : text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION)}…` : text,
    conditions: conditionsIn(`${publicText(formFields(a))}\n${text}`),
  };
}
