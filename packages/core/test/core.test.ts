import test from "node:test";
import assert from "node:assert/strict";
import * as ed from "@noble/ed25519";
import { bytesToHex } from "@noble/hashes/utils";
import { canonicalize } from "../src/canonical.js";
import {
  GOLDEN_SPEC_HASH,
  SPEC,
  attest,
  EVIDENCE,
  TAMPERED_EVIDENCE,
} from "./fixtures.js";
import { hashSpec, parseSpec, readingFromValue, applyRule } from "../src/spec.js";
import { hashEvidence, signAttestation, verifyAttestation } from "../src/attest.js";
import { verifyResolution, valueFromEvidence } from "../src/verify.js";

test("JCS: keys are sorted, no whitespace", () => {
  assert.equal(canonicalize({ b: 1, a: "x" }), '{"a":"x","b":1}');
  assert.equal(
    canonicalize({ z: [3, { y: true, x: null }], a: "q\n" }),
    '{"a":"q\\n","z":[3,{"x":null,"y":true}]}'
  );
  assert.equal(canonicalize(-0), "0");
  assert.throws(() => canonicalize(Number.NaN), /non-finite/);
});

test("spec hash matches the golden vector", () => {
  assert.equal(hashSpec(SPEC), GOLDEN_SPEC_HASH);
});

test("spec schema rejects invalid specs", () => {
  assert.throws(() => parseSpec({ v: 2 }));
  assert.throws(() => parseSpec({ ...SPEC, disputeSecs: 1 }));
});

test("reading uses micro-units and the rule is scaled", () => {
  assert.equal(readingFromValue(0.0123), 12_300);
  assert.equal(readingFromValue(-0.008), -8_000);
  assert.equal(applyRule(12_300, { op: "gte", threshold: 0.01 }), 1);
  assert.equal(applyRule(-8_000, { op: "gte", threshold: 0.01 }), 0);
  assert.equal(applyRule(10_000, { op: "gte", threshold: 0.01 }), 1);
  assert.equal(applyRule(9_999, { op: "gte", threshold: 0.01 }), 0);
});

test("evidence is re-read from the raw bytes", () => {
  assert.equal(valueFromEvidence(SPEC, EVIDENCE), -0.008);
  assert.equal(valueFromEvidence(SPEC, TAMPERED_EVIDENCE), 0.012);
});

test("attestation signs and verifies; tampering fails", async () => {
  const priv = "11".repeat(32);
  const pub = bytesToHex(ed.getPublicKey(priv));
  const sig = await signAttestation(attest, priv);
  assert.equal(await verifyAttestation(attest, sig, pub), true);
  assert.equal(await verifyAttestation({ ...attest, reading: 0 }, sig, pub), false);
});

test("verifyResolution accepts a correct attestation", async () => {
  const priv = "11".repeat(32);
  const pub = bytesToHex(ed.getPublicKey(priv));
  const sig = await signAttestation(attest, priv);
  const report = await verifyResolution({
    spec: SPEC,
    expectedSpecHash: GOLDEN_SPEC_HASH,
    evidence: EVIDENCE,
    attestation: attest,
    signature: sig,
    resolverPublicKey: pub,
  });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.recomputed?.reading, -8_000);
  assert.equal(report.recomputed?.outcome, 0);
});

test("verifyResolution rejects tampered evidence", async () => {
  const priv = "11".repeat(32);
  const pub = bytesToHex(ed.getPublicKey(priv));
  const sig = await signAttestation(attest, priv);
  const report = await verifyResolution({
    spec: SPEC,
    expectedSpecHash: GOLDEN_SPEC_HASH,
    evidence: TAMPERED_EVIDENCE,
    attestation: attest,
    signature: sig,
    resolverPublicKey: pub,
  });
  assert.equal(report.ok, false);
  assert.equal(report.evidenceHash, "mismatch");
  assert.equal(report.outcome, "mismatch");
});
