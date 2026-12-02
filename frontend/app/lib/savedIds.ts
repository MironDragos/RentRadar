/** Replaces reposts by their apartment, keeping order and dropping duplicates. Never removes a listing. */
export function swapSaved(ids: number[], redirects: Map<number, number>): number[] {
  const out: number[] = [];
  for (const id of ids) {
    const to = redirects.get(id) ?? id;
    if (!out.includes(to)) out.push(to);
  }
  return out;
}
