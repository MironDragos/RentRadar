import { getListing } from "../../../lib/api";

/** Same-origin proxy for the saved page (no CORS dependency, cached like the pages). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const data = await getListing((await ctx.params).id);
  if (!data) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(data, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
