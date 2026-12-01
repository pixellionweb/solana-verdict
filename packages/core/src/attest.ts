import * as ed from "@noble/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

// @noble/ed25519 v2 needs a sha512 implementation for its synchronous helpers
// (getPublicKey, sign). The async helpers use WebCrypto, but keeping both on
// the same hash makes the module consistent in Node, browsers and tests.
ed.etc.sha512Sync = (...messages: Uint8Array[]): Uint8Array => {
  const total = messages.reduce((sum, m) => sum + m.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const m of messages) {
    joined.set(m, offset);
    offset += m.length;
  }
  return sha512(joined);
};

export interface AttestationPayload {
  market: string;
  specHash: string; // hex
  reading: number;
  outcome: 0 | 1;
  evidenceHash: string; // hex
  postedAt: number; // unix seconds
}

/** Deterministic message signed by the resolver. */
export function attestationMessage(p: AttestationPayload): Uint8Array {
  const canonical = [
    p.market,
    p.specHash,
    String(p.reading),
    String(p.outcome),
    p.evidenceHash,
    String(p.postedAt),
  ].join("|");
  return utf8ToBytes(canonical);
}

export async function signAttestation(
  p: AttestationPayload,
  privateKeyHex: string
): Promise<string> {
  const sig = await ed.signAsync(attestationMessage(p), hexToBytes(privateKeyHex));
  return bytesToHex(sig);
}

export async function verifyAttestation(
  p: AttestationPayload,
  signatureHex: string,
  publicKeyHex: string
): Promise<boolean> {
  try {
    return await ed.verifyAsync(
      hexToBytes(signatureHex),
      attestationMessage(p),
      hexToBytes(publicKeyHex)
    );
  } catch {
    return false;
  }
}

export function hashEvidence(raw: Uint8Array): string {
  return bytesToHex(sha256(raw));
}
