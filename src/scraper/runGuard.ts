/** Share of the previous run's links a run must find before it may mark listings inactive. */
export const MIN_LINKS_RATIO = 0.9;

export function shouldMarkInactive(args: {
  linksFound: number;
  previousLinksFound: number | null;
  rateLimited: boolean;
}): boolean {
  if (args.rateLimited) return false;
  if (args.previousLinksFound === null) return true;
  return args.linksFound >= MIN_LINKS_RATIO * args.previousLinksFound;
}
