import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * next/link without prefetching. Every page renders on request and there are no
 * loading.tsx files, so a prefetch saves the visitor almost nothing, yet each link
 * that scrolls into view costs function calls (and crawlers trigger all of them).
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
