# Scripts

| File | Purpose | Task |
|---|---|---|
| `spike-create.ts` | Create a pm-AMM market with `authority = Verdict PDA` | E0.4 |
| `spike-resolve.ts` | Resolve that market from the PDA | E0.4 |
| `e2e.ts` | Full cycle: create → trade → attest → finalize → claim | E1.7 |
| `verify.ts` | Re-check an attestation from files | E2.8 |

Not written yet — they are the deliverables of the tasks above. Until then the
canonical reference is `docs/05-cpi-spike.md` §5 (how to print the account list
from the official SDK) and the pm-AMM builder kit at
https://predict-pm-amm.dev/hackathon.md.
