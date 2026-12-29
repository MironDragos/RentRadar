/**
 * Which robots may open the site. Everyone who says they are a robot is turned away, unless
 * listed here: a crawler that walks all ~26,000 ads uses up Vercel's free monthly CPU and
 * calls, and on 2026-12-29 blocking them one by one only made room for the next.
 *
 * next.config.ts applies this on the CDN, before any code runs; proxy.ts is the fallback.
 * The API has the same rule in the root vercel.json (keep them in step, there is a test).
 * A robot that pretends to be an ordinary browser is not caught here.
 */
export const ALLOWED_BOTS = [
  // Search
  "Googlebot", "Google-InspectionTool", "Google-Site-Verification", "bingbot", "YandexBot", "DuckDuckBot", "Applebot",
  // Link previews in chats and social apps (Instagram uses facebookexternalhit)
  "facebookexternalhit", "Facebot", "TelegramBot", "WhatsApp", "Viber", "Twitterbot", "LinkedInBot",
  "Slackbot", "Discordbot", "redditbot", "vkShare", "OdklBot", "SkypeUriPreview",
];

/** Regexes for the whole user-agent header, as `has` / `missing` in next.config.ts want them. */
export const ALLOWED_UA = `.*(?:${ALLOWED_BOTS.join("|")}).*`;

/**
 * What robots and scripts call themselves: a "(compatible; X; +https://…)" note, a telling word or
 * an HTTP library. "ubot" is left out: Cubot is a phone brand.
 */
export const ROBOT_UA = "(?:.*(?:compatible;|https?://|[Cc]rawl|[Ss]pider|[Ss]crap|[Ss]lurp|[Ff]etch|GoogleOther|meta-external|[Hh]eadless|[Pp]hantom|[Hh]ttp[Cc]lient|[Pp]ython|[Oo]k[Hh]ttp|[Gg]o-http|libwww|[Aa]xios|[^Uu][Bb]ot).*|[Bb]ot.*|curl.*|[Ww]get.*|Java/.*|node.*|undici.*)";

const robot = new RegExp(`^${ROBOT_UA}$`);
const allowed = new RegExp(`^${ALLOWED_UA}$`);

export const isUnwantedBot = (userAgent: string | null) => !userAgent || (robot.test(userAgent) && !allowed.test(userAgent));
