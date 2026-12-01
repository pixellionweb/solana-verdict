import type { Spec } from "../src/spec.js";
import { hashEvidence, type AttestationPayload } from "../src/attest.js";

/**
 * Golden vector shared with the Go port (Gnome Tavern). Changing the spec or
 * the canonicalizer must update this hash deliberately.
 */
export const GOLDEN_SPEC_HASH =
  "97c312c33c33b1350b727fe47056c4d74b01d28efe8f63c8f7644c7a67c9abfc";

export const SPEC: Spec = {
  v: 1,
  market: "44G7pa8yGpWtzQ5GjN5aFGFBXbEftpt8zfSWpWBTGm7c",
  question: "SOL-PERP funding >= 0.01% per 8h at 2026-12-08T00:00:00Z?",
  source: {
    kind: "funding",
    url: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT",
    pick: "lastFundingRate",
    scale: 100,
    at: "2026-12-08T00:00:00Z",
  },
  rule: { op: "gte", threshold: 0.01 },
  disputeSecs: 60,
};

export const EVIDENCE = new TextEncoder().encode(
  JSON.stringify({ lastFundingRate: "-0.00008" })
);
export const TAMPERED_EVIDENCE = new TextEncoder().encode(
  JSON.stringify({ lastFundingRate: "0.00012" })
);

export const attest: AttestationPayload = {
  market: SPEC.market,
  specHash: GOLDEN_SPEC_HASH,
  reading: -8_000,
  outcome: 0,
  evidenceHash: hashEvidence(EVIDENCE),
  postedAt: 1_796_145_600,
};
