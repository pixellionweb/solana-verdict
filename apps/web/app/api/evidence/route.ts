import { NextResponse } from "next/server";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const runtime = "nodejs";

const EVIDENCE_DIR =
  process.env.VERDICT_EVIDENCE_DIR ?? resolve(process.cwd(), "../../evidence");
const PUBLIC_EVIDENCE_DIR = resolve(process.cwd(), "public/evidence");

const HASH_RE = /^[0-9a-f]{64}$/;

/** Serve the raw evidence or signed attestation JSON committed by resolver/keeper. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const hash = params.get("hash") ?? "";
  const kind = params.get("kind") === "attestation" ? "attestation" : "evidence";
  if (!HASH_RE.test(hash)) {
    return NextResponse.json({ ok: false, error: "bad hash" }, { status: 400 });
  }
  const filename = kind === "attestation" ? `${hash}.attestation.json` : `${hash}.json`;
  for (const dir of [EVIDENCE_DIR, PUBLIC_EVIDENCE_DIR]) {
    const filePath = resolve(dir, filename);
    if (existsSync(filePath)) {
      const bytes = readFileSync(filePath);
      return new NextResponse(bytes, {
        headers: {
          "content-type":
            kind === "attestation" ? "application/json" : "application/octet-stream",
          "cache-control": "public, max-age=31536000",
        },
      });
    }
  }
  return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
}

/** Persist the evidence + signed payload next to the repo's proofs. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      hash?: string;
      rawBase64?: string;
      attestation?: unknown;
    };
    if (!body.hash || !HASH_RE.test(body.hash) || !body.rawBase64) {
      return NextResponse.json({ ok: false, error: "hash and rawBase64 required" }, { status: 400 });
    }
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    writeFileSync(
      resolve(EVIDENCE_DIR, `${body.hash}.json`),
      Buffer.from(body.rawBase64, "base64")
    );
    if (body.attestation) {
      writeFileSync(
        resolve(EVIDENCE_DIR, `${body.hash}.attestation.json`),
        JSON.stringify(body.attestation, null, 2) + "\n"
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
