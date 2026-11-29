#!/usr/bin/env node
/**
 * Usage:
 *   tsx packages/core/src/cli.ts verify <spec.json> <evidence.bin> <attestation.json>
 *
 * Prints a per-check report. Exit code 0 only when every check passes.
 */
import { readFileSync } from "node:fs";
import { parseSpec } from "./spec.js";
import { verifyResolution } from "./verify.js";

async function main() {
  const [cmd, specPath, evidencePath, attestationPath] = process.argv.slice(2);
  if (cmd !== "verify" || !specPath || !evidencePath || !attestationPath) {
    console.error("usage: verdict verify <spec.json> <evidence.bin> <attestation.json>");
    process.exit(2);
  }

  const spec = parseSpec(JSON.parse(readFileSync(specPath, "utf8")));
  const evidence = new Uint8Array(readFileSync(evidencePath));
  const att = JSON.parse(readFileSync(attestationPath, "utf8"));

  const report = await verifyResolution({
    spec,
    expectedSpecHash: att.expectedSpecHash,
    evidence,
    reading: att.reading,
    outcome: att.outcome,
    attestation: att.payload,
    signature: att.signature,
    resolverPublicKey: att.resolverPublicKey,
  });

  for (const [check, status] of Object.entries(report)) {
    if (check === "ok") continue;
    console.log(`${status === "ok" ? "PASS" : "FAIL"}  ${check}`);
  }
  console.log(report.ok ? "OK" : "MISMATCH");
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
