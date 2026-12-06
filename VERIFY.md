# Verify a Verdict resolution

Every resolution can be recomputed from public bytes. This page shows how to do
it for the live devnet demo market.

## The demo market

| | |
|---|---|
| Market | `HqSd4GGuwBnRKiKTjhewAgvWUsSt852G4XNXzKmLXXg6` |
| Question | Will SOL-PERP funding be at least 0.01% at expiry? |
| Spec | [`specs/seed-demo-funding-15m.json`](specs/seed-demo-funding-15m.json) |
| spec_hash | `98e8af2a7fdf6c81744629606d90a5565f6949148e5b0f84718f727def505c5c` |
| Attestation tx | [`2r3pKAv3FwyvwTRvHWTixAcbDqcV6apY6oeQUQq6M5jXyT7CQevvcLBMfpdzdTePFmx6cjvWHQhVqVU72dvpsxX`](https://solscan.io/tx/2r3pKAv3FwyvwTRvHWTixAcbDqcV6apY6oeQUQq6M5jXyT7CQevvcLBMfpdzdTePFmx6cjvWHQhVqVU72dvpsxX?cluster=devnet) |
| Finalize tx | [`362hNaQLjzq3QdZpwyhKqx9M3fopeUPLZGD3D2zZw7joE37Qfi3DS5FejavkgwPpwyWhvduVbSRwbzVVU6eZBKPM`](https://solscan.io/tx/362hNaQLjzq3QdZpwyhKqx9M3fopeUPLZGD3D2zZw7joE37Qfi3DS5FejavkgwPpwyWhvduVbSRwbzVVU6eZBKPM?cluster=devnet) |
| Evidence | [`evidence/1b01ad3f…bcf7.json`](evidence/1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7.json) |
| Result | `resolved = true`, `winning_side = NO`, reading `0.004397%` |

The keeper read Binance's `lastFundingRate` at expiry, stored the raw response,
signed the attestation with the resolver key and posted it on-chain. The
dispute window closed with no challenge, then `finalize` asked pm-AMM to
resolve the market.

## One command

```bash
pnpm verify \
  specs/seed-demo-funding-15m.json \
  evidence/1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7.json \
  evidence/1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7.attestation.json
```

Expected output:

```
PASS  specHash
PASS  evidenceHash
PASS  reading
PASS  outcome
PASS  signature
OK
```

## What is checked

1. **specHash** — `sha256(JCS(spec))` equals the hash stored in the on-chain
   `Spec` account and in the signed payload.
2. **evidenceHash** — `sha256(raw)` equals the payload's `evidenceHash`; the raw
   bytes are the upstream API response, not our paraphrase of it.
3. **reading** — the verifier re-parses the evidence (source kind, JSON path,
   scale) and recomputes the reading in micro-units; it must equal the attested
   value.
4. **outcome** — the rule is re-applied to the recomputed reading; it must equal
   the attested outcome.
5. **signature** — the ed25519 signature over the canonical payload verifies
   against the resolver public key.

Any single check can fail independently — that is the point.

## Re-check the on-chain side

- `Market.authority` equals the Verdict PDA
  `AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN`, so only the Verdict program
  could call `resolve_market` for this market (see `docs/08-decisions.md`,
  ADR-001).
- The `Spec` account is owned by the Verdict program
  `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ` and stores the same
  `spec_hash`; state `Finalized`.
- The Attestation account stores `reading`, `outcome`, `evidence_hash`,
  `posted_at` and `signer`.

## Dispute path

A second devnet market proves the challenge window:

| | |
|---|---|
| Market | `C35SH5Shrj6ddA7u4M1ANNVogfNjb52ffqLd3xuf3w6k` |
| Spec | [`specs/dispute-demo.json`](specs/dispute-demo.json) |
| Attestation | [`1Z9vYWHSF9FWTjD4hYVF3MWeQND18ArDowFrxAiPRP1ebehcNJXiYVrKjYNrTQFXNyjdDkedZEbnEdZkDaQpbLJ`](https://solscan.io/tx/1Z9vYWHSF9FWTjD4hYVF3MWeQND18ArDowFrxAiPRP1ebehcNJXiYVrKjYNrTQFXNyjdDkedZEbnEdZkDaQpbLJ?cluster=devnet) |
| Dispute (via the UI, burner) | [`44C2d2cR3V4b6…`](https://solscan.io/tx/44C2d2cR3V4b6Eq7vAxmYwaVv1ZoaXzrWiG1t4MWf8ti7vtBguZKH5mrTWDuWW2TnGEucoEiofbizs9EpDCZCB7s?cluster=devnet) |
| State | `Disputed` (2); `finalize` is rejected by the program and hidden in the UI |

The evidence for the disputed attestation also re-verifies:

```bash
pnpm verify specs/dispute-demo.json \
  evidence/d73bef8b7f7ce7571ef0c5687f7566a761eb2409aca41311efccaf99af8fdb61.json \
  evidence/d73bef8b7f7ce7571ef0c5687f7566a761eb2409aca41311efccaf99af8fdb61.attestation.json
```

## More evidence

- `docs/cpi-accounts.md` — the CPI account map and the E0.4 spike signatures.
- `docs/08-decisions.md` — ADR-001 (PDA authority), ADR-011 (bonds and
  `market_id`), ADR-013 (micro-unit readings), ADR-014 (outcome ↔ pm-AMM Side).
