"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext } from "react";
import { dict, localize, stripLang, type Dict, type Lang } from "./index";

const LangCtx = createContext<Lang>("ro");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangCtx.Provider value={lang}>{children}</LangCtx.Provider>;
}

/** Language, dictionary and a link helper for client components. */
export function useT(): { lang: Lang; t: Dict; href: (path: string) => string } {
  const lang = useContext(LangCtx);
  return { lang, t: dict(lang), href: (p: string) => localize(lang, p) };
}

/** The current page path without the /ru prefix. */
export function usePagePath(): string {
  return stripLang(usePathname());
}
