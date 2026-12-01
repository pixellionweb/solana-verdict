# Scripts

| File | Purpose | Task |
|---|---|---|
| `env.sh` | Activate the workspace-local Solana/Anchor toolchain (PATH, HOME, CARGO_HOME, RUSTUP_HOME) | E0.1 |
| `spike/account-map.ts` | Print the official SDK's account list for `initialize_market` / `resolve_market` | E0.3 |
| `spike/create-market.ts` | Create a pm-AMM market with `authority = Verdict PDA` (CPI `initialize_market`) | E0.4 |
| `spike/resolve-market.ts` | Resolve that market from the PDA (CPI `resolve_market`) | E0.4 |
| `spike/devnet.sh` | One command: wait for SOL → deploy → create → wait → resolve → proof JSON | E0.4 |
| `e2e.ts` | Full cycle: `happy`, `dispute` (finalize blocked), `negative` (early attest / double attest / early finalize) | E1.7 |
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
