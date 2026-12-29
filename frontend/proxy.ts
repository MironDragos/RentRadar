import { NextResponse, type NextRequest } from "next/server";
import { movedUrl } from "./app/lib/oldHost";

/**
 * Language: Russian pages live under /ru (shareable), Romanian at the root.
 * /ru/... is rewritten to the same page with an x-lang header; the choice is
 * remembered in a cookie, so a Russian reader who opens a plain link lands on
 * the Russian page. ?hl=ro switches back to Romanian.
 */
const YEAR = 60 * 60 * 24 * 365;

function withLang(req: NextRequest, lang: "ro" | "ru") {
  const headers = new Headers(req.headers);
  headers.set("x-lang", lang);
  return headers;
}

/**
 * AI-training crawlers also disallowed in robots.ts. They may keep a stale
 * robots.txt for a day, so turn them away here before a page hits the API.
 */
const BLOCKED_BOTS = /meta-externalagent|GPTBot|ClaudeBot|CCBot|Bytespider|Amazonbot|PetalBot/i;

export function proxy(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;

  if (BLOCKED_BOTS.test(req.headers.get("user-agent") ?? "")) {
    return new NextResponse("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const lang = req.cookies.get("lang")?.value;
  const moved = movedUrl(req.headers.get("host"), pathname, req.nextUrl.search, lang);
  if (moved) return NextResponse.redirect(moved, 308);
  // The saved-ads handover on the old address: no language redirect on top.
  if (searchParams.get("muta") === "1") return NextResponse.next({ request: { headers: withLang(req, "ro") } });

  if (pathname === "/ru" || pathname.startsWith("/ru/")) {
    const url = req.nextUrl.clone();
    url.pathname = pathname.slice(3) || "/";
    const res = NextResponse.rewrite(url, { request: { headers: withLang(req, "ru") } });
    if (req.cookies.get("lang")?.value !== "ru") res.cookies.set("lang", "ru", { path: "/", maxAge: YEAR });
    return res;
  }

  if (searchParams.get("hl") === "ro") {
    const url = req.nextUrl.clone();
    url.searchParams.delete("hl");
    const res = NextResponse.redirect(url);
    res.cookies.set("lang", "ro", { path: "/", maxAge: YEAR });
    return res;
  }

  if (req.cookies.get("lang")?.value === "ru") {
    const url = req.nextUrl.clone();
    url.pathname = pathname === "/" ? "/ru" : `/ru${pathname}`;
    return NextResponse.redirect(url);
  }

  return NextResponse.next({ request: { headers: withLang(req, "ro") } });
}

export const config = {
  // Pages only: not the Next or Vercel internals (analytics beacons), the image proxy or files with an extension.
  matcher: ["/((?!_next/|_vercel/|api/|favicon|.*\\..*).*)"],
};
