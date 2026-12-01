# Карта аккаунтов CPI pm-AMM

**Задача E0.3.** Источник правды — IDL `pm-amm@0.1.0` из пакета `@pm-amm/sdk@0.2.0`
(`node_modules/@pm-amm/sdk/src/idl/pm_amm.json`, копия — `programs/verdict/idls/pm_amm.json`)
и исходники `sparkfun-labs/pm-amm` (`anchor/programs/pm_amm/src/instructions/`).
Проверено live-вызовом на локальном валидаторе с клоном devnet-программы.

| | |
|---|---|
| Program ID | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet = mainnet) |
| Collateral (devnet) | mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, 6 decimals |
| Metaplex Metadata | `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s` |
| SPL Token | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` |
| Rent sysvar | `SysvarRent111111111111111111111111111111111` |

Дискриминаторы — стандартные Anchor `sha256("global:<ix>")[0..8]`, сверены с полем
`discriminator` в IDL:

| Инструкция | Дискриминатор |
|---|---|
| `initialize_market` | `[35, 35, 189, 193, 155, 48, 170, 203]` |
| `resolve_market` | `[155, 23, 80, 173, 46, 74, 23, 239]` |
| `deposit_liquidity` | `[245, 99, 59, 25, 151, 71, 233, 249]` |

---

## 1. `initialize_market(market_id: u64, end_ts: i64, name: string, initial_price_bps: u16)`

12 аккаунтов, порядок строгий (`AccountNotEnoughKeys` / `InvalidAccountData` иначе).

| # | Аккаунт | Signer | Writable | Адрес |
|---|---|---|---|---|
| 0 | `authority` | **да** | да | PDA Verdict `["authority"]`; **он же плательщик ренты** |
| 1 | `market` | нет | да | PDA pm-AMM `["market", u64_le(market_id)]` |
| 2 | `collateral_mint` | нет | нет | mUSDC |
| 3 | `yes_mint` | нет | да | PDA pm-AMM `["yes_mint", market]` |
| 4 | `no_mint` | нет | да | PDA pm-AMM `["no_mint", market]` |
| 5 | `vault` | нет | да | PDA pm-AMM `["vault", market]` |
| 6 | `yes_metadata` | нет | да | PDA Metaplex `["metadata", metaplex_id, yes_mint]` |
| 7 | `no_metadata` | нет | да | PDA Metaplex `["metadata", metaplex_id, no_mint]` |
| 8 | `token_metadata_program` | нет | нет | `metaqbxx…` |
| 9 | `system_program` | нет | нет | `11111111111111111111111111111111` |
| 10 | `token_program` | нет | нет | `Tokenkeg…` |
| 11 | `rent` | нет | нет | `SysvarRent…` |

Данные (Borsh): `u64 market_id · i64 end_ts · string name (u32 LE length + UTF-8) · u16 initial_price_bps`.

Ограничения pm-AMM:
- `end_ts > now + 300` (строго больше; `now` — Clock валидатора);
- `end_ts <= now + 50 лет`;
- `1 <= name.len() <= 64`;
- `initial_price_bps == 0` (legacy 50/50) или `100..=9900`.

## 2. `resolve_market(winning_side: Side)`

| # | Аккаунт | Signer | Writable | Адрес |
|---|---|---|---|---|
| 0 | `signer` | **да** | нет | PDA Verdict `["authority"]` |
| 1 | `market` | нет | да | рынок, у которого `market.authority == signer` |

`Side` — Borsh-enum: `Yes = 0`, `No = 1`. В аккаунте `Market.winning_side`
хранится `1 = Yes`, `2 = No`.

Ограничения pm-AMM: `now >= market.end_ts`, `!market.resolved`,
`!market.is_attached_to_group()` (леги групп разрешаются только каскадом).

---

## 3. Неочевидные выводы (стоили отладки)

1. **PDA-authority обязан быть системным аккаунтом без данных.**
   В `InitializeMarket` `authority` — это `#[account(mut)] Signer` и одновременно
   `payer` для `init` рынка, обоих минтов, vault и двух metadata-аккаунтов.
   System Program не может списать lamports с аккаунта, которым владеет наша
   программа, поэтому адрес `["authority"]` **нельзя** инициализировать как
   `Account<Authority>` с данными. Схема: перевести lamports с кошелька
   пользователя на PDA (system transfer), затем CPI. `docs/03-architecture.md`
   описывает `Authority`-аккаунт — от этого надо отказаться, bump берём из
   `find_program_address` и храним в `Spec`.
2. **Metadata создаёт не наш authority.** Внутри `initialize_market` pm-AMM делает
   CPI в Metaplex и подписывает его seeds **Market PDA** (он же mint authority
   YES/NO-минтов); наш PDA — только плательщик. Поэтому нам достаточно передать
   канонические metadata-PDA, вычисленные от минтов.
3. **Рента ~0.04 SOL на рынок.** Спайк держит на PDA 0.06 SOL с запасом;
   остаток можно возвращать в `create_market` продукта (E1.2).
4. **`resolve_market` проверяет `market.authority == signer` в самом pm-AMM.**
   Наша программа обязана подписать CPI через `invoke_signed` — иначе
   `Unauthorized`. Это и есть предмет спайка.
5. **`name` — Borsh-строка, не `[u8; 64]`.** На входе инструкции строка с
   u32-длиной; pm-AMM сам паддингует её в `Market.name`.

---

## 4. Как воспроизвести

> Спайк-инструкции удалены из продуктовой сборки 01.12.2026. Команды ниже
> относятся к тегу `pre-hackathon` (программа из того тега) либо к
> историческим devnet-подписям.

Локально (без devnet SOL) — валидатор с клоном реальной devnet-программы:

```bash
source scripts/env.sh
solana-test-validator --reset --url https://api.devnet.solana.com \
  --clone-upgradeable-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y \
  --clone-upgradeable-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s \
  --clone 3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ \
  --rpc-port 18899 --faucet-port 19900 --gossip-port 18000 --dynamic-port-range 18000-18100
solana airdrop 100 --url http://127.0.0.1:18899
solana program deploy target/deploy/verdict.so --url http://127.0.0.1:18899 \
  --program-id target/deploy/verdict-keypair.json
SOLANA_RPC_URL=http://127.0.0.1:18899 pnpm exec tsx scripts/spike/create-market.ts
SOLANA_RPC_URL=http://127.0.0.1:18899 WAIT=1 pnpm exec tsx scripts/spike/resolve-market.ts
```

## 5. Доказательства

**Devnet (реальные подписи, 29.11.2026):**

| Шаг | Подпись | Explorer |
|---|---|---|
| deploy | `3zVxTmQVG4C5XG9cFtWAngz4tWtm3ibNx6sEg75A79QNqFqHwdQ7aEU9NiGKxtEorfMmxGnKSsEyBCZpPjQQx2gg` | https://solscan.io/tx/3zVxTmQVG4C5XG9cFtWAngz4tWtm3ibNx6sEg75A79QNqFqHwdQ7aEU9NiGKxtEorfMmxGnKSsEyBCZpPjQQx2gg?cluster=devnet |
| create | `2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP` | https://solscan.io/tx/2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP?cluster=devnet |
| resolve | `Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9` | https://solscan.io/tx/Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9?cluster=devnet |

Devnet-рынок: `3NMQWNerfVzb2BfJ7PoUmS1Eg1QuAyd7wQGsMbduFoan`
(https://solscan.io/account/3NMQWNerfVzb2BfJ7PoUmS1Eg1QuAyd7wQGsMbduFoan?cluster=devnet),
authority `AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN`, `resolved = true`,
`winning_side = 1`.

**Локальный прогон (для воспроизведения без devnet-деплоя):**

| Шаг | Подпись (local validator) |
|---|---|
| create | `2hHzsRVZw76wUZ6LBEvttqbcwoM8QB7Qf1K3FMgaMuspoTJYzsXGbZBGoXfLgb4zmeLaNTdgr6wn5UHdKe1PAiPz` |
| resolve | `2c5LiCUCrPZNxikTm2rp7cZ9yi29N7LoACHqQecRZVuVas1tJ1FuDoXDayjRgg9NeucbRuXLQQbtd7PtKB9FarjT` |

Рынок `8WNJsxVWSZXuyETkFLe43UP1bYfxHMCcxu1s1NKaQg66`, authority
`AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN`. После `resolve`:
`resolved = true`, `winning_side = 1` (YES), `winning_side` в аккаунте хранится
как `1 = Yes / 2 = No`.

Локальный прогон шёл на валидаторе (`http://127.0.0.1:18899`) с **клоном
реального devnet-байткода** pm-AMM и Metaplex — поэтому он и предсказал
devnet-результат. Devnet-подписи выше получены тем же `scripts/spike/devnet.sh`.

Что именно доказывает прогон:

1. `Verdict → invoke_signed(["authority"]) → pm-AMM initialize_market` создаёт
   рынок, в котором `Market.authority` — PDA, а не кошелёк.
2. `Verdict → invoke_signed(["authority"]) → pm-AMM resolve_market` проходит
   проверку `market.authority == signer` внутри pm-AMM. Значит, разрешить такой
   рынок может только программа Verdict — это и есть ядро продукта.
