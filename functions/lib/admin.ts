async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function validAdmin(request: Request, expected?: string): Promise<boolean> {
  if (!expected) return false;
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const supplied = header.slice(7);
  if (!supplied) return false;
  const [a, b] = await Promise.all([digest(supplied), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Default deny for writes. Judges can still read data, run reviews (including resume),
// and run the context comparison, which does not change memories.
export async function requireAdminForWrites(
  request: Request,
  env: { PERPLORE_ADMIN_TOKEN?: string }
): Promise<Response | null> {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (method === "POST" && (path === "/api/review" || path === "/api/compare")) return null;
  if (await validAdmin(request, env?.PERPLORE_ADMIN_TOKEN)) return null;

  const configured = Boolean(env?.PERPLORE_ADMIN_TOKEN);
  return new Response(
    JSON.stringify({
      ok: false,
      error: "Read-only demo: changing shared memories requires the admin token.",
    }),
    {
      status: configured ? 401 : 403,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...(configured ? { "WWW-Authenticate": "Bearer" } : {}),
      },
    }
  );
}
