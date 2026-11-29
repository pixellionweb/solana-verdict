/**
 * Verdict keeper.
 *
 * Loop:
 *  1. list markets that have a Spec and are still Open
 *  2. if now >= resolve_at and no attestation yet -> adapter.read(spec)
 *  3. hash the raw response, compute outcome, post_attestation on-chain
 *  4. if now >= posted_at + dispute_secs and state is Attested -> finalize
 *
 * TODO(E2.7): wire the on-chain client. The task table in
 * docs/04-development-plan.md lists the acceptance criteria.
 */
import { getAdapter } from "@verdict/core";

const POLL_SECS = Number(process.env.KEEPER_POLL_SECS ?? 15);

async function tick(): Promise<void> {
  // TODO: fetch open specs from the Verdict program
  // const specs = await client.fetchOpenSpecs();
  // for (const { market, spec, state } of specs) {
  //   if (state === "open" && now() >= spec.resolveAt) {
  //     const reading = await getAdapter(spec.source.kind).read(spec);
  //     const evidenceHash = hashEvidence(reading.raw);
  //     const outcome = applyRule(reading.value, spec.rule);
  //     await client.postAttestation({ market, reading: reading.value, outcome, evidenceHash });
  //   }
  // }
  // TODO: finalize attested markets whose dispute window has passed
}

async function main(): Promise<void> {
  console.log(`[keeper] started, poll=${POLL_SECS}s, adapters=${Object.keys(
    (await import("@verdict/core")).adapters
  ).join(",")}`);
  for (;;) {
    try {
      await tick();
    } catch (err) {
      console.error("[keeper] tick failed:", err instanceof Error ? err.message : err);
    }
    await new Promise((r) => setTimeout(r, POLL_SECS * 1000));
  }
}

void main();
