import * as ed from "@noble/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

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
