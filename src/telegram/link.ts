// The ad id in a 999.md link, wherever it sits in a message:
// "uite: https://m.999.md/ru/12345678?utm=x" -> "12345678".

const AD_LINK = /(?:^|[\s(<"'])(?:https?:\/\/)?(?:www\.|m\.)?999\.md\/(?:ro|ru)\/(\d{5,12})(?=[/?#\s)>"']|$)/i;

/** The first 999.md ad id in the text, or null (no link, or a link that isn't an ad). */
export function adIdFromText(text: string): string | null {
  return AD_LINK.exec(text)?.[1] ?? null;
}

/** True when the message looks like it was meant as a link (so "I don't know this link" fits better than the menu hint). */
export const looksLikeLink = (text: string) => /https?:\/\/|999\.md|www\./i.test(text);
