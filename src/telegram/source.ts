// Where a person came from: the payload of a deep link t.me/<bot>?start=<source>.

/** null without a payload; the payload itself when it is a clean tag; "other" for anything else. */
export function parseSource(payload: string | undefined): string | null {
  if (!payload) return null;
  return /^[a-z0-9_]{1,32}$/.test(payload) ? payload : "other";
}
