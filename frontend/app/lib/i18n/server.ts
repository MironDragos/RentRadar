import { headers } from "next/headers";
import { dict, type Dict, type Lang } from "./index";

/** The page language, set by proxy.ts from the /ru prefix. */
export async function getLang(): Promise<Lang> {
  return (await headers()).get("x-lang") === "ru" ? "ru" : "ro";
}

export async function getT(): Promise<{ lang: Lang; t: Dict }> {
  const lang = await getLang();
  return { lang, t: dict(lang) };
}
