import { hashSpec, applyRule, type Spec } from "./spec.js";
import { hashEvidence, verifyAttestation, type AttestationPayload } from "./attest.js";

export interface VerifyInput {
  spec: Spec;
  expectedSpecHash: string;
  evidence: Uint8Array;
  reading: number;
  outcome: 0 | 1;
  attestation: AttestationPayload;
  signature: string;
  resolverPublicKey: string;
}

export interface VerifyReport {
  specHash: "ok" | "mismatch";
  evidenceHash: "ok" | "mismatch";
  outcome: "ok" | "mismatch";
  signature: "ok" | "mismatch";
  ok: boolean;
}

/**
 * Recomputes everything from scratch. No trust in the keeper, the API,
 * or our own database is required.
 */
export async function verifyResolution(input: VerifyInput): Promise<VerifyReport> {
  const specHash = hashSpec(input.spec) === input.expectedSpecHash ? "ok" : "mismatch";
  const evidenceHash = hashEvidence(input.evidence) === input.attestation.evidenceHash ? "ok" : "mismatch";
  const expectedOutcome = applyRule(input.reading, input.spec.rule);
  const outcome = expectedOutcome === input.outcome ? "ok" : "mismatch";
  const signature = (await verifyAttestation(
    input.attestation,
    input.signature,
    input.resolverPublicKey
  ))
    ? "ok"
    : "mismatch";

  return {
    specHash,
    evidenceHash,
    outcome,
    signature,
    ok: [specHash, evidenceHash, outcome, signature].every((s) => s === "ok"),
  };
}
