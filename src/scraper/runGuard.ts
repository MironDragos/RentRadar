/** Share of the previous run's links a run must find before it may mark listings inactive. */
export const MIN_LINKS_RATIO = 0.9;
/** Max share of the ads read that may fail before inactive marking is skipped. */
export const MAX_FAILED_RATIO = 0.1;

export function shouldMarkInactive(args: {
  linksFound: number;
  previousLinksFound: number | null;
  rateLimited: boolean;
  failed: number;
  /** Ad pages the run tried to read; defaults to linksFound. */
  attempted?: number;
}): boolean {
  if (args.rateLimited) return false;
  if (args.failed > MAX_FAILED_RATIO * (args.attempted ?? args.linksFound)) return false;
  if (args.previousLinksFound === null) return true;
  return args.linksFound >= MIN_LINKS_RATIO * args.previousLinksFound;
}
