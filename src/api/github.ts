// Starts a GitHub Actions workflow (workflow_dispatch) with GITHUB_DISPATCH_TOKEN.
const REPO = () => process.env.GITHUB_REPOSITORY?.trim() || "MironDragos/RentRadar";

/** Null when GITHUB_DISPATCH_TOKEN isn't set; throws only on a network error. */
export async function dispatchWorkflow(
  workflow: string, inputs: Record<string, string>, fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; detail?: string } | null> {
  const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!token) return null;
  const res = await fetchImpl(`https://api.github.com/repos/${REPO()}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "rentradar-cron",
    },
    body: JSON.stringify({ ref: "main", inputs }),
  });
  return { ok: res.ok, status: res.status, detail: res.ok ? undefined : (await res.text()).slice(0, 300) };
}
