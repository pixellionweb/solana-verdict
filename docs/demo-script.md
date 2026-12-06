# Demo video script — Verdict

**Target runtime:** 2:40. **Hard cap:** 3:00. **Voice-over:** English. **UI:** English.

**Live demo:** <https://solana-verdict.vercel.app>
**Repo:** <https://github.com/pixellionweb/solana-verdict>

The video must prove five things:

1. A pm-AMM market can have a **program PDA** as its authority.
2. A resolution is a **signed attestation** over a public spec and raw upstream bytes.
3. **Anyone can recompute** the resolution (the CLI prints five PASS lines).
4. A resolution can be **disputed** inside the window; `finalize` is then rejected.
5. New markets can be **created and traded** from the UI with a burner wallet.

---

## Before recording — RU checklist

- [ ] `curl https://solana-verdict.vercel.app/api/health` возвращает
      `"ok":true`, `"cluster":"devnet"`, `"rpcHost":"devnet.rpc.orbitflare.com"`,
      `"sponsorSecret":true`.
- [ ] На спонсорском кошельке `9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS`
      не меньше **3 SOL**:
      `solana balance 9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS --url https://api.devnet.solana.com`
- [ ] Keeper запущен (`source scripts/env.sh && pnpm keeper`). Рынки `D7RxaG…`
      и `E79Fky…` уже аттестованы; keeper финализирует их через час. Для записи
      можно использовать финализированный `HqSd4G…` и спорный `C35S…`.
- [ ] Открыты вкладки (слева направо):
      1. <https://solana-verdict.vercel.app>
      2. <https://solana-verdict.vercel.app/market/HqSd4GGuwBnRKiKTjhewAgvWUsSt852G4XNXzKmLXXg6>
      3. <https://solana-verdict.vercel.app/market/C35SH5Shrj6ddA7u4M1ANNVogfNjb52ffqLd3xuf3w6k>
      4. <https://github.com/pixellionweb/solana-verdict/blob/main/VERIFY.md>
         (репозиторий должен быть уже public)
      5. <https://solscan.io/tx/2r3pKAv3FwyvwTRvHWTixAcbDqcV6apY6oeQUQq6M5jXyT7CQevvcLBMfpdzdTePFmx6cjvWHQhVqVU72dvpsxX?cluster=devnet>
      6. <https://solscan.io/tx/362hNaQLjzq3QdZpwyhKqx9M3fopeUPLZGD3D2zZw7joE37Qfi3DS5FejavkgwPpwyWhvduVbSRwbzVVU6eZBKPM?cluster=devnet>
      7. терминал в корне репозитория, шрифт 16–18 pt.
- [ ] Команда проверки уже набрана в терминале и один раз прогнана, затем экран
      очищен:
      ```bash
      pnpm verify \
        specs/seed-demo-funding-15m.json \
        evidence/1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7.json \
        evidence/1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7.attestation.json
      ```
- [ ] Браузер: 100 % zoom, окно 1440×900 или 1920×1080, закладки скрыты,
      тёмная тема сайта, никаких расширений. Для чистого burner'а — новое
      incognito-окно (спонсор выдаст 0.15 SOL; **Fund** в шапке — 1000 mUSDC,
      либо 100 mUSDC из `/api/faucet`, если внешний фаусет упёрся в дневной лимит).
- [ ] Запись: 1080p, 30 fps, микрофон проверен, уведомления выключены
      (Focus / Do Not Disturb), курсор крупный.
- [ ] Прогнать создание рынка **до записи** (dry run), чтобы знать тайминги;
      кнопка «Create market» и депозит ликвидности занимают ~10–20 с.

> Не показывать в кадре: `.env.local`, Vercel dashboard, ключи OrbitFlare/Pyth,
> `id.json`, чужие вкладки. В кадре только devnet-адреса и публичные ссылки.

---

## Timeline

### 0:00–0:12 — Hook

**Screen:** home page, no scrolling, cursor still.
**Click:** none.
**Say:**
> Prediction markets are only as good as their resolution. On pm-AMM, one key
> decides who gets paid. Verdict replaces that key with a program.

### 0:12–0:32 — The live markets

**Screen:** slowly scroll the market list; hover the cards.
**Click:** none.
**Say:**
> These are live pm-AMM markets on Solana devnet. Every resolution is a signed
> attestation over a public spec and the raw upstream evidence. One market is
> finalized, one is disputed — and all of them can be recomputed.

### 0:32–1:02 — A resolved market

**Screen:** open the `HqSd4G…` tab (or click its card). Point at the Resolution
card and the Spec card.
**Click:**
- `Resolution` — outcome **NO**, reading **0.004397**, evidence hash, dispute
  window.
- `Spec` — source `funding · fapi.binance.com`, rule `gte 0.01`, spec hash
  `98e8af…`.
- Optionally click the evidence hash to show the raw JSON for two seconds.
**Say:**
> This market asked whether SOL-PERP funding was at least zero point zero one
> percent. The keeper read Binance, signed the reading, and posted the hash of
> the raw response on-chain. The challenge window closed with no dispute, and
> finalize resolved the market through pm-AMM. The result was NO.

### 1:02–1:32 — Verify it yourself

**Screen:** switch to the terminal. Run the command. Hold on the output.
**Click:** Enter.
**Expected output:**
```
PASS  specHash
PASS  evidenceHash
PASS  reading
PASS  outcome
PASS  signature
OK
```
**Say:**
> Anyone can verify it with one command. It re-derives the spec hash, the
> evidence hash, the reading, the outcome, and the resolver's signature. Five
> independent checks — all pass. If any one of them failed, the resolution would
> be invalid.

### 1:32–1:55 — The dispute

**Screen:** switch to the `C35S…` tab. Show `Disputed — arbitration pending`;
optionally show the dispute tx in the pre-opened Solscan tab.
**Click:** scroll to the Resolution card; hover the dispute tx link.
**Say:**
> If the resolver is wrong, anyone can dispute inside the window by posting a
> bond. The program freezes the market: finalize is rejected, and the dispute
> goes to arbitration. This market is disputed right now.

### 1:55–2:28 — Create and trade

**Screen:** open <https://solana-verdict.vercel.app/create>.
**Click:**
1. Choose the **Funding rate** template.
2. Leave the prefilled question (or change the threshold/date to a near one).
3. Keep the dispute window short (60–600 s) for the demo.
4. Click **Create market**; wait for the transaction and the new market page.
5. In the Trade panel, buy a small **YES** position (e.g. 5 mUSDC).
6. Show the position/pools and the confirmed transaction.

**Say:**
> Creating a market is one flow: pick a template, set the rule, deposit
> liquidity. The market's authority is a PDA, so only the program can resolve
> it. A new user gets a burner wallet and can trade immediately.

### 2:28–2:45 — Close

**Screen:** back to the home page (or the resolved market). Post-production end
card with the two URLs.
**Click:** none.
**Say:**
> Verdict is live on devnet: the program, the keeper, the UI, and a public
> verification guide. The repo is open. This is the resolution layer pm-AMM
> needs.

**End card:**
```
solana-verdict.vercel.app
github.com/pixellionweb/solana-verdict
```

---

## If something breaks

| Problem | What to do |
|---|---|
| Home page slow / market card missing | Use the direct market URLs in the tabs; they bypass the list. |
| Burner has no SOL | Reload; the sponsor drip is 0.15 SOL. Check `/api/health`; if `sponsorSecret:false`, the Vercel env is broken — do not record. |
| Burner has SOL but no mUSDC | Click **Fund** in the header. The external pm-AMM faucet may be at its daily cap; the app then falls back to `/api/faucet`, which sends 100 mUSDC from the sponsor. |
| Create flow fails | Skip the create segment; use the attested `E79Fky…` market for the "live state" and finish at 2:10. The core proof is the resolved market + verify. |
| Verify command fails | Stop. Do not fake it; fix the spec/evidence paths first (run it once before recording). |
| `Disputed` page shows no dispute tx link | Use the pre-opened Solscan tab with the dispute tx. |

**Hard rule:** if the video would exceed 3:00, cut the create segment, not the
verification segment.

## Post-production

1. Trim dead air; keep the verify output readable for at least 4 seconds.
2. Optional captions (YouTube auto-captions are enough).
3. Upload **unlisted** to YouTube (or Loom); title:
   `Verdict — verifiable resolution for pm-AMM prediction markets`.
4. Add the URL to `README.md` and `docs/submission.md`.
5. Keep the raw recording; judges may ask for it.
