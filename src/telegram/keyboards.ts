// The persistent menu under the chat and the language picker.
import { InlineKeyboard, Keyboard } from "grammy";
import { t, type Lang } from "./i18n/index.js";

export type MenuAction = "check" | "search" | "budget" | "watched" | "switchLang";
const ACTIONS: MenuAction[] = ["check", "search", "budget", "watched", "switchLang"];

/**
 * Reply keyboard, always visible: [check, search] / [budget, watched]. The language
 * is changed with /limba; the old "Limba: RU" button still works on old keyboards.
 */
export function menuKeyboard(lang: Lang): Keyboard {
  const m = t(lang).menu;
  return new Keyboard()
    .text(m.check).text(m.search).row()
    .text(m.budget).text(m.watched)
    .resized().persistent();
}

/**
 * Which menu button a text is, in either language: after a language switch the
 * old keyboard may still be on screen, and its buttons must keep working.
 */
/** Labels the menu had before, still on some people's screens. */
const OLD_LABELS: Record<string, MenuAction> = { "Искать сейчас": "search" };

export function menuAction(text: string): MenuAction | null {
  const old = OLD_LABELS[text.trim()];
  if (old) return old;
  for (const lang of ["ro", "ru"] as const) {
    const m = t(lang).menu;
    const hit = ACTIONS.find((a) => m[a] === text.trim());
    if (hit) return hit;
  }
  return null;
}

/** [Română ✓] [Русский]: callback data "l:ro" / "l:ru". */
export function langKeyboard(selected: Lang): InlineKeyboard {
  const mark = (l: Lang) => `${t(l).lang[l]}${l === selected ? " ✓" : ""}`;
  return new InlineKeyboard().text(mark("ro"), "l:ro").text(mark("ru"), "l:ru");
}
