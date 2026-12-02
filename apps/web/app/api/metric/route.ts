import { NextResponse } from "next/server";

export const runtime = "nodejs";

const ALLOWED_HOSTS = new Set([
  "fapi.binance.com",
  "hermes.pyth.network",
  "pyth.dourolabs.app",
  "api.coingecko.com",
]);

/**
 * Devnet-only metric proxy. The browser cannot rely on source CORS, so the
 * server fetches the raw bytes and hands them back base64-encoded. The client
 * hashes exactly these bytes as evidence.
 */
export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    if (!url) return NextResponse.json({ ok: false, error: "url required" }, { status: 400 });
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
      return NextResponse.json(
        { ok: false, error: `host not allowed: ${parsed.hostname}` },
        { status: 400 }
      );
    }
    const pyth = parsed.hostname.includes("pyth");
    const apiKey = process.env.PYTH_API_KEY;
    const headers =
      pyth && apiKey ? { authorization: `Bearer ${apiKey}` } : undefined;
    const res = await fetch(url, { cache: "no-store", headers });
    const bytes = Buffer.from(await res.arrayBuffer());
    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      raw: bytes.toString("base64"),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
