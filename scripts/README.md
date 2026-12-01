# Scripts

| File | Purpose | Task |
|---|---|---|
| `env.sh` | Activate the workspace-local Solana/Anchor toolchain (PATH, HOME, CARGO_HOME, RUSTUP_HOME) | E0.1 |
| `spike/account-map.ts` | Print the official SDK's account list for `initialize_market` / `resolve_market` | E0.3 |
| `spike/create-market.ts` | **Archived** (tag `pre-hackathon`): create a market with `authority = Verdict PDA` | E0.4 |
| `spike/resolve-market.ts` | **Archived** (tag `pre-hackathon`): resolve that market from the PDA | E0.4 |
| `spike/devnet.sh` | **Archived** (tag `pre-hackathon`): deploy → create → wait → resolve | E0.4 |
| `e2e.ts` | `happy`, `dispute` (finalize blocked), `negative` (early/double attest, early finalize), `liquidity` (PDA deposits mUSDC) | E1.2 / E1.7 |
| `keeper-demo.ts` | Create a market with a spec file so the keeper can run the full loop | E2.7 |
| `verify.ts` | Re-check an attestation from files | E2.8 |

Local run (no devnet SOL needed): see `docs/cpi-accounts.md` §4 — a
`solana-test-validator` with the real devnet pm-AMM/Metaplex accounts cloned.

Devnet run:

```bash
source scripts/env.sh
scripts/spike/devnet.sh
```

`devnet.sh` is idempotent about deployment (it upgrades the program if it already
exists) and writes evidence to `.toolchain/devnet-proof.json`.
