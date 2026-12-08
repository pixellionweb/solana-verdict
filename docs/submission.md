# Hackathon submission — Verdict

**Hackathon:** Solana Dev Upgrade — Perps Hackathon (Perps & Prediction Markets), December 2026.
**Deadline:** 8 December 2026, 21:00 UTC (22:00 CET).
**Track:** Prediction Markets · **Bounty:** Best use of the pm-AMM by PREDICT Spark.

| | |
|---|---|
| **Project** | Verdict |
| **Tagline** | Verifiable resolution for pm-AMM prediction markets on Solana |
| **Live demo** | <https://solana-verdict.vercel.app> |
| **Repository** | <https://github.com/pixellionweb/solana-verdict> |
| **Video** | <https://youtu.be/EM676RLJEhY> |
| **Team** | pixellionweb |
| **Network** | Solana devnet |

---

## One-liner

Verdict replaces the single resolution key of a pm-AMM market with a program: the
market's authority becomes a PDA, the resolution is a signed attestation over a
public spec and raw upstream evidence, anyone can challenge it during a
bond-backed dispute window, and anyone can recompute the outcome with one
command.

## Short description (≈100 words — safe for a form field)

> Verdict is a verifiable resolution layer for pm-AMM prediction markets on
> Solana. Today a pm-AMM market is resolved by a single authority key. Verdict
> makes that authority a program PDA: the market is created against a spec whose
> hash is stored on-chain, a keeper posts a signed attestation together with the
> hash of the raw upstream evidence, and anyone can dispute it inside a
> bond-backed window. After the window, `finalize` calls pm-AMM's
> `resolve_market`. A CLI re-derives the spec hash, evidence hash, reading,
> outcome and signature — five independent checks. Live on devnet with a
> create/trade/resolve UI, a keeper and four markets.

## Full description (≈450 words)

Prediction markets are only as good as their resolution. On pm-AMM, the market's
`authority` decides the winning side. That is a single key. For perps-native
questions — funding-rate thresholds, liquidation cascades, price strikes — the
resolver is exactly the party users are least able to audit.

Verdict turns that key into a program. When a market is created, Verdict CPIs
into pm-AMM with `authority = Verdict PDA`, and stores a `Spec` account with
`sha256(JCS(spec))` on-chain. The spec is the complete machine-checkable
resolution rule: source URL, JSON path, scale, operator, threshold and resolve
time. Nothing about the resolution is hidden in an operator's database.

At `resolve_at`, a keeper reads the source, stores the raw response and posts an
attestation: the reading in micro-units, the outcome, `sha256(raw)` and an
ed25519 signature. Anyone can recompute the reading from the raw bytes, apply
the rule again and verify the signature. The on-chain `Attestation` account
keeps `evidence_hash`, `posted_at` and `signer`.

The attestation opens a bond-backed dispute window. A challenger can call
`dispute`, freezing the market; `finalize` is then rejected by the program. If
the window closes unchallenged, `finalize` CPIs into pm-AMM's `resolve_market`
with the correct side mapping (`winning_side = 1 - outcome`). Winners claim from
pm-AMM as usual.

The proof is deliberately boring: `pnpm verify <spec> <evidence> <attestation>`
prints five independent PASS lines — specHash, evidenceHash, reading, outcome,
signature — or fails. The demo in `VERIFY.md` re-checks a live devnet market
whose attestation and finalize transactions are on Solscan.

**Why pm-AMM.** pm-AMM's authority is configurable, so it can be a program —
this is not possible on venues where the operator controls resolution. pm-AMM's
LP design also survives longshots and expiry, which is exactly where perps-native
markets live. Verdict is not another AMM; it is the missing resolution half of
pm-AMM.

**What is live on devnet.** The Verdict program
(`9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`) with five instructions
(`create_market`, `deposit_liquidity`, `post_attestation`, `dispute`,
`finalize`); a keeper with funding/price adapters; a Next.js UI with burner
wallets, a sponsor drip, market creation from templates, trading, resolution,
dispute and claim; and four live markets — one finalized end-to-end, two
attested/resolved, one disputed.

**Limitations, stated honestly.** Devnet only. Disputes pause the market;
on-chain arbitration (bond slashing / panel resolution) is v2. The keeper is a
permissioned attestor today, but attestations are permissionlessly verifiable
and challengeable, and anyone can run a keeper.

**What's next.** Mainnet deployment, arbitration v2, more adapters and
templates, durable evidence storage (S3/R2), and integration with more pm-AMM
markets.

---

## What we built during the hackathon

- **Program** (Rust/Anchor): `create_market`, `deposit_liquidity`,
  `post_attestation`, `dispute`, `finalize`; Spec/Attestation/Dispute accounts;
  resolver bonds; PDA authority; CPI into pm-AMM. Deployed on devnet.
- **Core** (TypeScript): canonical JSON (JCS) spec hashing, micro-unit readings,
  ed25519 attestations, evidence re-derivation, the `verify` CLI.
- **Keeper**: scans Spec accounts, matches the `specs/` registry, reads the
  metric, posts the attestation at `resolve_at`, finalizes after the window.
- **Web UI** (Next.js 15 / React 19): burner wallets with a server-side sponsor
  drip and an mUSDC faucet fallback, market list, trade, create wizard
  (3 templates), resolution panel, dispute, finalize, claim; deployed on Vercel.
- **Devnet proof**: resolved market `HqSd4G…` (attest `2r3pK…`, finalize
  `362hN…`), disputed market `C35S…` (dispute `44C2d…`), attested seeds
  `D7RxaG…` / `E79Fky…`.
- **Docs**: architecture, ADRs, operations, `VERIFY.md`, demo script.

## How Verdict uses pm-AMM

1. **Market creation.** `create_market` CPIs into pm-AMM's `initialize_market`
   with `authority = Verdict PDA` (`AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN`).
   The PDA must remain a system account with no data so pm-AMM can use it as
   the rent payer (ADR-009).
2. **Liquidity.** `deposit_liquidity` funds the PDA's mUSDC account and CPIs into
   pm-AMM's `deposit_liquidity`, so the UI can seed a market immediately.
3. **Resolution.** `finalize` CPIs into pm-AMM's `resolve_market`; because
   Verdict's outcome is `0 = NO, 1 = YES` and pm-AMM's `Side` is `Yes = 0,
   No = 1`, the program passes `1 - outcome` (ADR-014).
4. **Authority.** `Market.authority` is the Verdict PDA, so only the program can
   resolve — and the program only signs after the attestation, evidence hash and
   dispute window.

## Why this is verifiable

- `sha256(JCS(spec))` is stored on-chain and in the signed payload.
- `sha256(raw)` commits to the exact upstream response, not a paraphrase.
- The verifier re-parses the evidence, recomputes the reading in micro-units and
  re-applies the rule.
- The ed25519 signature binds the payload to the resolver.
- Five checks, five independent ways to fail. No admin override.

## Tech stack

Rust · Anchor 1.2.2 · Solana/Agave · TypeScript · Next.js 15 · React 19 ·
`@solana/web3.js` · pm-AMM SDK · JCS · ed25519 · Vercel.

## Deployed addresses

| | |
|---|---|
| Verdict program | `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ` |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| mUSDC mint | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |
| Authority PDA | `AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN` |
| Resolved demo market | `HqSd4GGuwBnRKiKTjhewAgvWUsSt852G4XNXzKmLXXg6` |
| Disputed market | `C35SH5Shrj6ddA7u4M1ANNVogfNjb52ffqLd3xuf3w6k` |

## Links

- Live demo: <https://solana-verdict.vercel.app>
- Demo video: <https://youtu.be/EM676RLJEhY>
- Verification guide: <https://github.com/pixellionweb/solana-verdict/blob/main/VERIFY.md>
- Resolved market attestation: <https://solscan.io/tx/2r3pKAv3FwyvwTRvHWTixAcbDqcV6apY6oeQUQq6M5jXyT7CQevvcLBMfpdzdTePFmx6cjvWHQhVqVU72dvpsxX?cluster=devnet>
- Finalize: <https://solscan.io/tx/362hNaQLjzq3QdZpwyhKqx9M3fopeUPLZGD3D2zZw7joE37Qfi3DS5FejavkgwPpwyWhvduVbSRwbzVVU6eZBKPM?cluster=devnet>
- Dispute: <https://solscan.io/tx/44C2d2cR3V4b6Eq7vAxmYwaVv1ZoaXzrWiG1t4MWf8ti7vtBguZKH5mrTWDuWW2TnGEucoEiofbizs9EpDCZCB7s?cluster=devnet>

## Form field mapping

| Field | What to paste |
|---|---|
| Project name | `Verdict` |
| Tagline | `Verifiable resolution for pm-AMM prediction markets on Solana` |
| Track | `Prediction Markets` + bounty `Best use of the pm-AMM by PREDICT Spark` |
| Short description | the ≈100-word block above |
| Full description | the ≈450-word block above |
| GitHub | `https://github.com/pixellionweb/solana-verdict` |
| Live demo | `https://solana-verdict.vercel.app` |
| Video | https://youtu.be/EM676RLJEhY |
| Team | `pixellionweb` |
| X / social | `[X_POST_URL]` |
| How did you use pm-AMM? | the “How Verdict uses pm-AMM” block |

## Checklist before submitting (RU)

- [x] **Репозиторий public**: GitHub → Settings → General → Change visibility.
- [x] В README добавлены live URL и ссылка на видео.
- [x] Видео ≤3:00 загружено (unlisted): <https://youtu.be/EM676RLJEhY> — ссылка в README; при отправке вставить в поле Video.
- [ ] `curl https://solana-verdict.vercel.app/api/health` — `ok`, `devnet`,
      `sponsorSecret:true`.
- [ ] На сайте работает burner (0.15 SOL + 1000 mUSDC), сделка и создание рынка.
- [ ] Рынки в консистентном состоянии: `HqSd4G…` finalized, `C35S…` disputed,
      `D7RxaG…`/`E79Fky…` attested или finalized.
- [ ] Секретов нет в git:
      `git grep -nE "ORBIT-|pyth_|SPONSOR_SECRET|api_key="` не должен находить
      реальные ключи; `.env.local` и `.toolchain/` в `.gitignore`.
- [ ] Выбран трек **PREDICT pm-AMM** (и основной Prediction Markets).
- [ ] Форма отправлена **до 8 декабря 2026, 21:00 UTC (22:00 CET)**;
      скриншот/письмо с подтверждением сохранены.
- [ ] После сабмита проверить, что live URL и видео открываются в
      incognito-окне.
