// The Facebook Page "RentRadar Chirii Chișinău": the one place its public URL lives on
// the API side (Telegram channel posts, bot texts). The site has its own copy in
// frontend/app/lib/links.ts (NEXT_PUBLIC_FB_PAGE_URL), being a separate package.
export const DEFAULT_FB_PAGE_URL = "https://www.facebook.com/profile.php?id=61597597971491";

/**
 * FB_PAGE_URL from env when it is a plain https facebook.com URL (safe to put in an
 * HTML href and in Telegram HTML as is: no & < > " '), else the default.
 */
export function fbPageUrl(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.FB_PAGE_URL?.trim();
  return v && /^https:\/\/(www\.|m\.)?facebook\.com\/[^\s&<>"']+$/.test(v) ? v : DEFAULT_FB_PAGE_URL;
}

export const FB_PAGE_URL = fbPageUrl();
