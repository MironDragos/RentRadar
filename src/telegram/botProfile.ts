// The bot's public profile: name, descriptions, commands and menu button, in
// Romanian (default) and Russian. Used by bot:webhook and channel:setup.
// Reads what Telegram has first and sets only what differs: setMyName in
// particular is rate-limited hard, so a rerun must not call it again.
import type { Api } from "grammy";
import type { LanguageCode } from "grammy/types";
import { t } from "./i18n/index.js";

/**
 * Which language codes get which texts. Without a code: everyone whose Telegram
 * is in another language. Ukrainian and Belarusian get Russian, as in the bot.
 */
export const PROFILE_LANGS: { code: LanguageCode | undefined; lang: "ro" | "ru" }[] = [
  { code: undefined, lang: "ro" },
  { code: "ro", lang: "ro" },
  { code: "ru", lang: "ru" },
  { code: "uk", lang: "ru" },
  { code: "be", lang: "ru" },
];

const sameCommands = (a: { command: string; description: string }[], b: { command: string; description: string }[]) =>
  a.length === b.length && a.every((c, i) => c.command === b[i]!.command && c.description === b[i]!.description);

/** Brings the bot's name, descriptions, commands and menu button in line with the texts. api null: dry run. */
export async function syncBotProfile(api: Api, o: { dryRun: boolean; log?: (line: string) => void }): Promise<void> {
  const log = o.log ?? console.log;
  for (const { code, lang } of PROFILE_LANGS) {
    const d = t(lang);
    const opts = code ? { language_code: code } : {};
    const where = code ?? "default";
    const steps: [string, () => Promise<boolean>, () => Promise<unknown>][] = [
      ["name", async () => (await api.getMyName(opts)).name === d.name, () => api.setMyName(d.name, opts)],
      ["short description", async () => (await api.getMyShortDescription(opts)).short_description === d.shortDescription,
        () => api.setMyShortDescription(d.shortDescription, opts)],
      ["description", async () => (await api.getMyDescription(opts)).description === d.description,
        () => api.setMyDescription(d.description, opts)],
      ["commands", async () => sameCommands(await api.getMyCommands(opts), d.commands), () => api.setMyCommands(d.commands, opts)],
    ];
    for (const [what, same, set] of steps) {
      if (await same()) continue;
      if (o.dryRun) log(`Bot ${what} (${where}): would set.`);
      else {
        await set();
        log(`Bot ${what} (${where}): set.`);
      }
    }
  }
  // The menu button opens the commands list.
  if ((await api.getChatMenuButton()).type !== "commands") {
    if (o.dryRun) log("Bot menu button: would set to the commands list.");
    else {
      await api.setChatMenuButton({ menu_button: { type: "commands" } });
      log("Bot menu button: set to the commands list.");
    }
  }
}
