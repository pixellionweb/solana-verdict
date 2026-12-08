# Verdict

**Verifiable resolution for prediction markets on Solana.**

**Live demo:** <https://solana-verdict.vercel.app> · **Verify a resolution:** [`VERIFY.md`](VERIFY.md) · **Demo video:** <https://youtu.be/EM676RLJEhY>

**New here?** Read [`docs/README.md`](docs/README.md) for the current status, the handoff prompt and the next steps.

Prediction markets on [pm-AMM](https://predict-pm-amm.dev/) are resolved by a single key. Verdict replaces that key with a program: a market is created so that `market.authority` is a PDA, and the PDA only signs a resolution that matches a published, machine-checkable spec — after an attestation, an evidence hash and a dispute window.

> Today anyone who holds the resolution key decides who gets paid. After Verdict, the market decides.

---

## Why pm-AMM

| Approach | Problem for markets with a deadline |
|---|---|
| Order book | Nobody quotes a two-sided market on a 50% longshot; LPs vanish near expiry |
| LMSR | LPs are guaranteed to lose everything at expiry |
| Constant-product AMM | LVR explodes near 50% and near expiry — LPs bleed unevenly |
| **pm-AMM** | Uniform LVR and dynamic liquidity withdrawal (√(T−t)): LP losses are predictable, not total |

Verdict adds the missing half of the protocol: pm-AMM already lets the market authority be an arbitrary account — so it can be a program. That is not possible on order-book venues, where resolution is controlled by the operator.

**Flagship markets are perps-native:** funding-rate thresholds, open-interest drops, liquidation cascades, price strikes. These are risks a perp trader cannot hedge with another perp — only with a prediction market.

---

## How it works

```
create_market ──CPI──▶ pm-AMM.initialize_market(authority = Verdict PDA)
                              │
                    users trade YES/NO on pm-AMM
                              │
   resolve_at ──▶ keeper reads the metric ──▶ post_attestation(reading, outcome, sha256(evidence))
                              │
                     dispute window (bonds on both sides)
                              │
                 finalize ──CPI──▶ pm-AMM.resolve_market(outcome)
                              │
                    winners claim 1 USDC per winning token
```

Anyone can re-verify the outcome:

```bash
pnpm verify ./specs/<spec>.json ./evidence/<hash>.json ./evidence/<hash>.attestation.json
```

The verifier recomputes `sha256(JCS(spec))`, hashes the raw API response, re-applies the rule and checks the resolver signature. Five independent checks, five ways to fail.

---

## UI

![Verdict market list](docs/screenshots/home.png)

| Market page | Resolved by code |
|---|---|
| ![Market](docs/screenshots/market.png) | ![Resolved](docs/screenshots/resolved.png) |
| **Create a market** | **Disputed** |
| ![Create](docs/screenshots/create.png) | ![Disputed](docs/screenshots/disputed.png) |

The demo runs on devnet: a visitor gets a burner wallet funded by
`/api/sponsor` and an mUSDC faucet (the pm-AMM faucet when it is available,
otherwise `/api/faucet`, which transfers from the sponsor's token account),
trades through the pm-AMM SDK, and can create a market from three templates. [`VERIFY.md`](VERIFY.md) walks through
re-checking a live resolution with one command.

## Repository layout

```
docs/                 research, architecture, plan, ADRs
programs/verdict/     Anchor program (PDA authority + CPI into pm-AMM)
packages/core/        chain-agnostic spec, hashing, adapters, attestations
keeper/               watches markets, reads metrics, posts attestations
apps/web/             create / trade / resolve UI (burner wallets for onboarding)
scripts/              devnet helpers and e2e
```

## Status

**Built during the December 2026 hackathon; live on devnet and on Vercel.**
The riskiest assumption — a pm-AMM market whose `authority` is a program PDA —
was validated first and grew into the product program, keeper and UI. See
[`docs/hackathon-scope.md`](docs/hackathon-scope.md) for the pre-work /
hackathon split.

| Milestone | State |
|---|---|
| Research and concept | done (pre-hackathon) |
| Environment + CPI spike | **done on devnet** (pre-hackathon) |
| Program (5 instructions) | create/attest/dispute/finalize + bonds + **liquidity deposit**, deployed on devnet |
| Keeper + adapters | **done** (JCS, specs, adapters, signed attestations, verify CLI); pyth uses `PYTH_API_KEY` |
| Web UI | **done**: burner wallet, market list, trade, create wizard, resolution panel |
| Demo + submission | **live on Vercel**; demo video published (unlisted); submission form pending (deadline 8 Dec 2026, 21:00 UTC) |

The product program is deployed on devnet:
[`9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`](https://solscan.io/account/9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ?cluster=devnet)
(232 360 bytes, [last upgrade tx](https://solscan.io/tx/5LZaR8gnABsbcMZrkEYbPzE8BsJFLDMTPTDH8MoBoCyZSri6xVEQyqPpE5QkosMHabczoYp35wZvouVQfjrfVYpd?cluster=devnet)).
The CPI spike it grew out of (same program id, previous bytecode) is proven by
[market creation](https://solscan.io/tx/2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP?cluster=devnet)
with `authority = PDA` and [resolution](https://solscan.io/tx/Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9?cluster=devnet)
from that PDA.

End-to-end test (local validator with cloned devnet pm-AMM, or devnet):

```bash
pnpm --filter @verdict/web build       # Next.js UI (apps/web)
pnpm --filter @verdict/web dev         # http://localhost:3000

pnpm exec tsx scripts/e2e.ts happy     # create → attest → finalize
pnpm exec tsx scripts/e2e.ts dispute   # dispute blocks finalize
pnpm exec tsx scripts/e2e.ts negative  # early/double attest, early finalize
```

Devnet P1 run (01.12.2026, after the ADR-014 outcome fix):
[create](https://solscan.io/tx/4DQxiTUCcXaahZdT79wbU3HQqP3wpiKZVcZqVrjek1cUCo4iYFVT8KmvcXnBL4K9eMPVgn1RUwdtNTSjj1iqRJ6a?cluster=devnet)
→ [attest outcome=YES](https://solscan.io/tx/3Ft4jJsf7rK7ni3zVYLV5RftxMho68VU6mbUXZqk2Ezo8e15BbxvMQF2JavczKVAQKytQoxpvXcXdHarERA18bTV?cluster=devnet)
→ [finalize](https://solscan.io/tx/qjDDw3z2JynDGTQB4XSnHLBxsUgG5ikw9ao4F5KKstEVt1QwXbjquUioxKEN2ERwfkntTJAhvGzQyHUJXoFbUQF?cluster=devnet);
market [`HZD7…SG12`](https://solscan.io/account/HZD7V9EoTa6ZPCyM82MEWKgEYKGPn3YTr8H1ghcUSG12?cluster=devnet),
`state = Finalized`, `resolved = true`, `winning_side = 1` (YES).

Liquidity deposit on devnet (01.12.2026): [create](https://solscan.io/tx/5pjRdzMzEFNg5A2bYVGmVQWLP4u9g7CYn8dErzhaatzzXdx5Y92jQg3KGJoRTRxppoDw2NivkgCuiqPPGJRGnVsL?cluster=devnet)
→ [deposit 50 mUSDC](https://solscan.io/tx/dxddMr4dVfCQq8q491i9ahaiG3jKimw8AhhJMHYxFvuSadfD6iRmuBUvN6FWk3yAJLXGLWLEywTg9iEkWEiwASw?cluster=devnet);
market [`5mys…4kpC`](https://solscan.io/account/5mysHmW7yqEmTuepanVry94UuF9jxZDnLRCxeVdQ4kpC?cluster=devnet) has `L_0 > 0` and the PDA owns LP shares.

## Local development

The program is already deployed on devnet; rebuild/redeploy it only if you change
the Rust code.

```bash
cp .env.example .env.local
cp apps/web/.env.example apps/web/.env.local
source scripts/env.sh        # sandboxed Agave/Anchor toolchain + root .env.local
pnpm install

pnpm keeper                       # attest/finalize loop
pnpm --filter @verdict/web dev    # http://localhost:3000
```

Only for program changes:

```bash
source scripts/env.sh
anchor build
anchor deploy --provider.cluster devnet
```

The toolchain lives in `.toolchain/` and is activated by `source scripts/env.sh`
(see [`docs/06-operations.md`](docs/06-operations.md)). Use pnpm: the `~/.npm`
cache on the dev machine is not writable (`npm --cache /tmp/npmcache` also works).

## Docs

| | |
|---|---|
| [Docs index & handoff](docs/README.md) | current status, reading order, prompt for a new chat |
| [Hackathon terms](docs/02-hackathon.md) | prizes, judging criteria, deadlines |
| [Architecture](docs/03-architecture.md) | accounts, instructions, state machine, CPI |
| [Development plan](docs/04-development-plan.md) | phases, tasks, gates, scope ladder |
| [CPI spike](docs/05-cpi-spike.md) | the make-or-break experiment |
| [Operations](docs/06-operations.md) | toolchain, devnet, faucets, conventions |
| [Reuse plan](docs/07-reuse-plan.md) | same core for Agent Arena and Gnome Tavern |
| [Decisions](docs/08-decisions.md) | ADR log |
| [Verify](VERIFY.md) | one-command proof of a live devnet resolution |
| [Hackathon scope](docs/hackathon-scope.md) | pre-work vs. work built during the hackathon |
| [CPI accounts](docs/cpi-accounts.md) | pm-AMM account map and spike signatures |
| [Demo script](docs/demo-script.md) | shot list, clicks and English voice-over for the ≤3 min video |
| [Submission](docs/submission.md) | form copy, links and pre-submit checklist |

## Built for

Solana «Perps and Prediction Markets» hackathon, December 2026. pm-AMM program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`.

## License

MIT
