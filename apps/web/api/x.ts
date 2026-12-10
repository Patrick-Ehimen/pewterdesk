// `/x/<id>` (rewritten here by vercel.json): a shared chart's page. Reads the
// share by its id through PewterDesk Cloud's `shared_chart`, with the
// project's public anon key - the same two values the app is built with, set
// on Vercel as PEWTERDESK_CLOUD_URL and PEWTERDESK_CLOUD_KEY.

import { gonePage, isShare, pageHeaders, SHARE_ID, sharePage } from "./_page.js";

const env = (name: string): string | undefined =>
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[name];

export async function GET(request: Request): Promise<Response> {
  const cloud = env("PEWTERDESK_CLOUD_URL")?.trim().replace(/\/+$/, "") ?? "";
  const key = env("PEWTERDESK_CLOUD_KEY")?.trim() ?? "";
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const gone = (status: number) =>
    new Response(gonePage(), {
      status,
      headers: pageHeaders(cloud, "public, s-maxage=60"),
    });
  if (!cloud.startsWith("https://") || !key) return gone(503);
  if (!SHARE_ID.test(id)) return gone(404);

  let share: unknown;
  try {
    const answer = await fetch(`${cloud}/rest/v1/rpc/shared_chart`, {
      method: "POST",
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ share_id: id }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!answer.ok) return gone(502);
    share = await answer.json();
  } catch {
    return gone(502);
  }
  if (!isShare(share) || share.id !== id) return gone(404);
  // Kept a minute at the edge: a chart taken down stops showing soon after.
  return new Response(sharePage(share, cloud), {
    status: 200,
    headers: pageHeaders(cloud, "public, s-maxage=60, stale-while-revalidate=300"),
  });
}
