# CPI-спайк: главный технический риск

> **Исторический runbook.** Спайк пройден 29.11.2026, план A реализован.
> Раздел «план B» ниже оставлен как история; не активировать.

> **Обновление 01.12.2026.** Спайк выполнен и подтверждён на devnet (E0.4/E0.5).
> Инструкции `spike_create` / `spike_resolve` удалены из продуктовой сборки
> программы; они остаются в теге `pre-hackathon` и в истории devnet. Скрипты
> `scripts/spike/*` относятся к этому тегу.

**Задача E0.4. Срок — 30 ноября 2026.** От результата зависит вся архитектура: план A (PDA-authority через CPI) или план B.

---

## 0. Зачем

`pm-AMM` требует, чтобы `resolve_market` подписал ключ, равный `market.authority`. Мы утверждаем, что этим ключом может быть **PDA нашей программы**, и тогда только наш код способен разрешить рынок.

Это надо доказать **до** старта хакатона, потому что:
- если не работает — рушится весь нарратив «изменяем модель доверия» и нужно срочно менять архитектуру;
- отладка CPI занимает часы, а 6 декабря этих часов не будет.

---

## 1. Критерии приёмки

Спайк успешен, если на devnet выполнены **все** пункты:

- [ ] Программа `verdict` задеплоена на devnet;
- [ ] Рынок создан инструкцией нашей программы, и в аккаунте `Market` поле `authority` равно PDA нашей программы (не кошельку);
- [ ] `resolve_market` вызван нашей программой через `invoke_signed`, транзакция успешна;
- [ ] В explorer видны обе подписи, `resolved = true`, `winning_side` соответствует переданному;
- [ ] Скрипт спайка лежит в репозитории и воспроизводится одной командой.

Если хотя бы один пункт не выполнен к концу 30 ноября — фиксируем план B (см. §7).

---

## 2. Подготовка окружения (E0.1)

На машине есть Node 25 и Rust 1.95, но **нет** `solana` и `anchor`.

```bash
# Solana CLI (Anza)
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
solana -V

# Anchor через avm
cargo install --git https://github.com/coral-xyz/anchor avm --force
avm install latest
avm use latest
anchor -V
```

Если `release.anza.xyz` недоступен — старый адрес `https://release.solana.com/stable/install`.

**Обходной путь, если тулчейн не ставится за час:** собрать спайк в [Solana Playground](https://beta.solpg.io) (браузерная IDE с деплоем на devnet) и подтвердить гипотезу там. Тогда локальную установку делаем параллельно.

---

## 3. Кошелёк и SOL (E0.2)

```bash
solana-keygen new --outfile ~/.config/solana/id.json   # если ещё нет
solana config set --url devnet
solana address
solana balance
```

Нужно **≥ 3 SOL** на деплой программы (rent) + транзакции.

Источники (пробовать по порядку, каждый может быть с лимитом):
1. `solana airdrop 2` (часто отвечает rate limit);
2. https://faucet.solana.com (веб-фаусет);
3. фаусет pm-AMM: `POST https://pm-amm-devnet.vercel.app/api/faucet` с телом `{"wallet":"<pubkey>"}` — даёт 1000 mUSDC и немного SOL;
4. попросить в Discord хакатона (OrbitFlare/PREDICT) — организаторы это ожидают.

Ключ **никогда** не коммитим. В репозитории только `.env.example`.

---

## 4. Получить IDL pm-AMM (E0.3)

Три способа, пробовать по порядку:

**A. Из установленного SDK** — IDL встроен в типы:

```bash
mkdir -p /tmp/pm && cd /tmp/pm && npm i @pm-amm/sdk --cache /tmp/npmcache
node -e "const m=require('@pm-amm/sdk'); console.log(Object.keys(m))"
# IDL обычно доступен как именованный экспорт или внутри dist/index.d.ts
```

**B. С сайта/репозитория:**

```bash
curl -sL https://raw.githubusercontent.com/sparkfun-labs/pm-amm/main/idls/pm_amm.json -o pm_amm.json
# если 404 — посмотреть дерево репозитория и найти файл IDL
```

**C. С цепи (Anchor 0.30+):**

```bash
anchor idl fetch GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y -o pm_amm.json
```

Проверка: в JSON есть инструкции `initialize_market` и `resolve_market`.

---

## 5. Узнать точный список аккаунтов

CPI падает с `AccountNotEnoughKeys` / `InvalidAccountData`, если список аккаунтов не совпал. Самый надёжный способ — **распечатать инструкцию, которую строит официальный SDK**, и повторить порядок.

```js
// /tmp/pm/spy.cjs
const { Connection, PublicKey, Keypair } = require("@solana/web3.js");
const { PmAmmClient } = require("@pm-amm/sdk");

(async () => {
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  const kp = Keypair.generate();
  const client = PmAmmClient.fromProvider(
    { connection: conn, publicKey: kp.publicKey,
      signTransaction: async (t) => t,
      signAllTransactions: async (t) => t },
    new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
    new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ")
  );
  const ix = await client.ix.initializeMarket({
    authority: kp.publicKey,       // ← позже здесь будет PDA
    marketId: 1,
    endTs: Math.floor(Date.now() / 1000) + 3600,
    name: "spike",
    initialPriceBps: 5000,
  });
  ix.keys.forEach((k, i) => console.log(i, k.pubkey.toBase58(), "signer:", k.isSigner, "writable:", k.isWritable));
})();
```

Тот же приём — для `resolve_market`. Сохраняем вывод в `docs/cpi-accounts.md`: это наша карта аккаунтов для Rust.

**Важно:** если в списке есть аккаунты, которые SDK выводит сам (mints, vault, metadata, config, counter), их надо повторить и в Rust — с теми же seeds.

---

## 6. Спайк-программа

Минимальная программа с двумя инструкциями. Никакой бизнес-логики — только доказательство, что CPI от PDA работает.

```rust
// programs/verdict/src/lib.rs (версия для спайка)
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::Instruction, program::invoke_signed};

declare_id!("11111111111111111111111111111111"); // заменить после anchor init

#[program]
pub mod verdict {
    use super::*;

    /// CPI: создать рынок, где authority = наш PDA
    pub fn spike_create<'info>(
        ctx: Context<'_, '_, '_, 'info, SpikeCreate<'info>>,
        market_id: u64,
        end_ts: i64,
        name: String,
        initial_price_bps: u16,
    ) -> Result<()> {
        let bump = ctx.bumps.authority;
        let seeds: &[&[u8]] = &[b"authority", &[bump]];

        // data = discriminator("global:initialize_market") ++ borsh(args)
        let data = build_ix_data("initialize_market", &(market_id, end_ts, name, initial_price_bps))?;

        let ix = Instruction {
            program_id: ctx.accounts.pm_amm_program.key(),
            accounts: ctx.remaining_accounts.iter().map(|a| AccountMeta {
                pubkey: *a.key,
                is_signer: a.key == &ctx.accounts.authority.key(), // PDA подписывает
                is_writable: a.is_writable,
            }).collect(),
            data,
        };

        invoke_signed(&ix, &ctx.remaining_accounts, &[seeds])?;
        Ok(())
    }

    /// CPI: разрешить рынок от имени того же PDA
    pub fn spike_resolve<'info>(
        ctx: Context<'_, '_, '_, 'info, SpikeResolve<'info>>,
        winning_side: u8,
    ) -> Result<()> {
        let bump = ctx.bumps.authority;
        let seeds: &[&[u8]] = &[b"authority", &[bump]];
        let data = build_ix_data("resolve_market", &(winning_side,))?;
        // ... тот же паттерн
        Ok(())
    }
}

#[derive(Accounts)]
pub struct SpikeCreate<'info> {
    /// CHECK: PDA, подписывающий CPI
    #[account(mut, seeds = [b"authority"], bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: программа pm-AMM
    pub pm_amm_program: UncheckedAccount<'info>,
    /// CHECK: payer
    #[account(mut)]
    pub payer: Signer<'info>,
}
```

**Дискриминатор:** `sha256("global:initialize_market")[0..8]` — Anchor-конвенция. Если pm-AMM собран на Anchor, это сработает; если нет — взять из IDL поле `discriminator`.

**Порядок аккаунтов** — строго как в §5. `remaining_accounts` передаём в том же порядке; signer-флаг ставим только для PDA.

---

## 7. Если не работает — план B

Признаки провала: `Unauthorized`, `InvalidAccountData`, `Signature verification failed` на `resolve_market`, невозможность собрать account list.

**План B (снижение амбиции, сохранение продукта):**
- Рынки создаёт пользователь, `market.authority` = сервисный ключ Verdict (не PDA).
- Программа Verdict хранит `Spec`, `Attestation`, `Dispute` и **не** вызывает `resolve_market`; вместо этого keeper подписывает разрешение сервисным ключом.
- Нарратив меняется с «изменить модель доверия» на «сделать разрешение прозрачным и проверяемым до подписи», но остаётся сильным.
- Потеря: `Invoke`-глубина интеграции; выигрыш: гарантированно работающий продукт.

План B — не позор. Хуже — 7 декабря обнаружить, что CPI не собирается.

---

## 8. Что закоммитить после спайка

- `scripts/spike/create-market.ts`, `scripts/spike/resolve-market.ts` — воспроизводимые скрипты;
- `docs/cpi-accounts.md` — карта аккаунтов из §5;
- `docs/08-decisions.md` — ADR-001 «PDA-authority подтверждён / не подтверждён»;
- скриншот explorer с `authority == PDA`.

---

## 9. Таймбокс

| Время | Что делаем |
|---|---|
| 0:00–1:00 | Установка тулчейна (или Playground как обход) |
| 1:00–1:30 | Кошелёк, SOL, IDL |
| 1:30–2:30 | Распечатка аккаунтов SDK, карта аккаунтов |
| 2:30–5:00 | Программа, сборка, деплой |
| 5:00–7:00 | `spike_create`, отладка account list |
| 7:00–8:00 | `spike_resolve` |

Если к 8 часам `resolve` не проходит — **не продолжаем**, переключаемся на план B и идём по графику. Возврат к плану A возможен позже, если появится запасной день.
