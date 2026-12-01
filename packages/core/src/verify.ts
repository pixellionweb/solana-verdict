import { hashSpec, applyRule, readingFromValue, type Spec } from "./spec.js";
import { hashEvidence, verifyAttestation, type AttestationPayload } from "./attest.js";
import { pickPath, toNumber } from "./adapters/fetch.js";

/**
 * Re-derive the normalized value from the raw evidence, using only the spec.
 * This is the step that makes the resolution checkable by a third party: the
 * keeper's reading is never trusted.
 */
export function valueFromEvidence(spec: Spec, raw: Uint8Array): number {
  const json: unknown = JSON.parse(new TextDecoder().decode(raw));
  switch (spec.source.kind) {
    case "pyth": {
      const parsed = (json as { parsed?: Array<{ price?: { price?: string; expo?: number } }> })
        .parsed;
      const entry = parsed?.[0]?.price;
      if (!entry) throw new Error("pyth evidence: no parsed price");
      return toNumber(entry.price, "pyth.price") * Math.pow(10, entry.expo ?? 0);
    }
    case "funding": {
      const picked = pickPath(json, spec.source.pick ?? "lastFundingRate");
      return toNumber(picked, "lastFundingRate") * (spec.source.scale ?? 100);
    }
    case "http-json": {
      const picked = pickPath(json, spec.source.pick);
      return toNumber(picked, `pick(${spec.source.pick ?? "$"})`) * (spec.source.scale ?? 1);
    }
    default:
      throw new Error(`unknown source kind: ${(spec.source as { kind: string }).kind}`);
  }
}

export interface VerifyInput {
  spec: Spec;
  /** spec_hash stored in the on-chain Spec account. */
  expectedSpecHash: string;
  /** Raw bytes of the upstream response (evidence.json). */
  evidence: Uint8Array;
  attestation: AttestationPayload;
  signature: string;
  resolverPublicKey: string;
}

export interface VerifyReport {
  specHash: "ok" | "mismatch";
  evidenceHash: "ok" | "mismatch";
  reading: "ok" | "mismatch";
  outcome: "ok" | "mismatch";
  signature: "ok" | "mismatch";
  ok: boolean;
  /** What the evidence actually says, recomputed from scratch. */
  recomputed: { reading: number; outcome: 0 | 1 } | null;
}

/**
 * Recomputes everything from scratch. No trust in the keeper, the API,
 * or our own database is required.
 */
export async function verifyResolution(input: VerifyInput): Promise<VerifyReport> {
  const computedSpecHash = hashSpec(input.spec);
  const specHash =
    computedSpecHash === input.expectedSpecHash &&
    input.attestation.specHash === input.expectedSpecHash
      ? "ok"
      : "mismatch";

  const evidenceHash =
    hashEvidence(input.evidence) === input.attestation.evidenceHash ? "ok" : "mismatch";

  let reading: "ok" | "mismatch" = "mismatch";
  let outcome: "ok" | "mismatch" = "mismatch";
  let recomputed: { reading: number; outcome: 0 | 1 } | null = null;
  try {
    const value = valueFromEvidence(input.spec, input.evidence);
    const expectedReading = readingFromValue(value);
    const expectedOutcome = applyRule(expectedReading, input.spec.rule);
    recomputed = { reading: expectedReading, outcome: expectedOutcome };
    reading = expectedReading === input.attestation.reading ? "ok" : "mismatch";
    outcome = expectedOutcome === input.attestation.outcome ? "ok" : "mismatch";
  } catch {
    // Unparseable evidence: reading/outcome stay mismatched.
  }

  const signature = (await verifyAttestation(
    input.attestation,
    input.signature,
    input.resolverPublicKey
  ))
    ? "ok"
    : "mismatch";

  const ok = [specHash, evidenceHash, reading, outcome, signature].every((s) => s === "ok");
  return { specHash, evidenceHash, reading, outcome, signature, ok, recomputed };
}
