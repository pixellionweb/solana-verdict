# Архитектура Verdict

## 0. As-built (6 декабря 2026)

Source of truth: `programs/verdict/src/lib.rs` and
[`programs/verdict/idls/verdict.json`](../programs/verdict/idls/verdict.json).
The design notes below are the original sketch; where they differ, the IDL and
this section win.

**Instructions (5, deployed):**

| Instruction | Args | Key accounts |
|---|---|---|
| `create_market` | `market_id: u64`, `spec_hash: [u8;32]`, `name: string`, `end_ts: i64`, `initial_price_bps: u16`, `resolve_at: i64`, `dispute_secs: i64`, `resolver_bond: u64` | payer, authority PDA, market, YES/NO mints + metadata, vault, spec, collateral mint, pm-AMM, token/metadata/system/rent |
| `deposit_liquidity` | `amount: u64` | payer, authority, market, spec, collateral mint, vault, user collateral, LP position, pm-AMM, system, token |
| `post_attestation` | `reading: i64`, `outcome: u8`, `evidence_hash: [u8;32]` | market, spec, attestation, resolver, escrow, system |
| `dispute` | `reason_hash: [u8;32]` | market, spec, attestation, dispute, disputer, escrow, system |
| `finalize` | — | authority, market, spec, attestation, escrow, resolver, pm-AMM, system |

**Accounts.** `Spec` (130 B), `Attestation` (122 B), `Dispute` (89 B). The
`authority` PDA (`["authority"]`) is a **system account with no data** (ADR-009)
so pm-AMM can use it as the rent payer. The `escrow` PDA holds bonds.

**CPI.** `create_market` → pm-AMM `initialize_market(authority = PDA)`;
`deposit_liquidity` → pm-AMM `deposit_liquidity`; `finalize` → pm-AMM
`resolve_market(winning_side = 1 - outcome)` (ADR-014: Verdict `0 = NO,
1 = YES`; pm-AMM `Yes = 0, No = 1`).

**State machine.** `Open → Attested → Finalized`; `Attested → Disputed` freezes
`finalize`. `Void` is reserved in the enum but no instruction sets it. There is
no separate `claim_bond`: bond settlement happens in the attestation/finalize
paths. `initialize_authority` is not an instruction — the PDA is a system
account created implicitly.

---

## 1. Идея в одном абзаце

Рынок на pm-AMM разрешается ключом `market.authority`. Мы создаём рынки так, что этот ключ — **PDA программы Verdict**, а не кошелёк человека. Следовательно, рынок физически не может быть разрешён в обход правил Verdict: только наша программа, только после аттестации, только после окна спора. Разрешение становится проверяемым: спецификация и доказательство хэшируются и публикуются, любой может пересчитать результат.

## 2. Компоненты

```
┌──────────────────────────────────────────────────────────────────┐
│ apps/web — Next.js                                               │
│  create (шаблоны) · trade (pm-AMM SDK) · resolve (таймер, спор)  │
└───────────────┬──────────────────────────────────────────────────┘
                │ @verdict/core + @pm-amm/sdk
┌───────────────▼──────────────────────────────────────────────────┐
│ programs/verdict — Anchor                                        │
│  Authority PDA ──CPI──▶ pm-AMM (initialize_market/resolve_market)│
│  Spec PDA · Attestation PDA · Dispute PDA · Escrow PDA           │
└───────────────▲──────────────────────────────────────────────────┘
                │ post_attestation / finalize
┌───────────────┴──────────────────────────────────────────────────┐
│ keeper/ — Node-сервис                                            │
│  наблюдает рынки → в момент resolve_at читает метрику →          │
│  подписывает аттестацию → публикует on-chain → финализирует      │
└───────────────┬──────────────────────────────────────────────────┘
                │ HTTPS
        Pyth Hermes · Binance funding · произвольный JSON API
```

## 3. On-chain модель

### 3.1 PDA

| Аккаунт | Seeds | Назначение |
|---|---|---|
| `Authority` | `["authority"]` | Единственный подписант CPI в pm-AMM. Это и есть `market.authority`. **Системный аккаунт без данных** (см. ADR-009): pm-AMM использует его как плательщика ренты. |
| `Spec` | `["spec", market]` | Правило разрешения: хэш спеки, время, окно спора, состояние. |
| `Attestation` | `["att", market]` | Опубликованное чтение: значение, исход, хэш доказательства, залог. |
| `Dispute` | `["dispute", market]` | Причина спора, встречающий залог, время. |
| `Escrow` | `["escrow", market]` | Залог резолвера и залог спорщика. |

`market` — публичный ключ рынка pm-AMM, выведенный как `deriveMarketPda(pm_amm_program, market_id)`.

### 3.2 Данные

```rust
pub struct Spec {
    pub market: Pubkey,
    pub spec_hash: [u8; 32],      // sha256(JCS(spec))
    pub resolve_at: i64,
    pub dispute_secs: i64,
    pub state: State,
    pub resolver: Pubkey,         // право на первую аттестацию
    pub resolver_bond: u64,
    pub bump: u8,
}

pub enum State { Open, Attested, Disputed, Finalized, Void }

pub struct Attestation {
    pub market: Pubkey,
    pub reading: i64,             // значение в целочисленном масштабе
    pub outcome: u8,              // 0 = нет, 1 = да
    pub evidence_hash: [u8; 32],  // sha256(сырой ответ API)
    pub posted_at: i64,
    pub signer: Pubkey,
    pub bump: u8,
}
```

`Void` — аварийное состояние: рынок отменяется, если аттестация невозможна (источник недоступен). В MVP достаточно ручного перевода в `Void` владельцем программы; деньги возвращаются через `resolve_market` в пользу… — **открытый вопрос**, см. §9.

> **Note (6 Dec 2026):** the table below is the original design sketch. The
> implemented set is in §0; `initialize_authority`, `claim_bond` and
> `void_market` are not part of the deployed program.

### 3.3 Инструкции

| # | Инструкция | Аргументы | Ключевые проверки |
|---|---|---|---|
| 1 | `initialize_authority` | — | Один раз; создаёт PDA |
| 2 | `create_market` | `market_id`, `spec_hash`, `name`, `end_ts`, `initial_price_bps`, `resolve_at`, `dispute_secs`, `resolver_bond` | `end_ts > now+300`, `resolve_at ≥ end_ts`, `dispute_secs ∈ [60, 7d]`, `resolver_bond > 0` (см. ADR-011) |
| 3 | `post_attestation` | `reading`, `outcome`, `evidence_hash` | `now ≥ resolve_at`, `state == Open`, `signer == resolver` (MVP) |
| 4 | `dispute` | `reason_hash` | `state == Attested`, `now < posted_at + dispute_secs`, залог внесён |
| 5 | `finalize` | — | `state == Attested`, `now ≥ posted_at + dispute_secs` → CPI `resolve_market(outcome)` |
| 6 | `claim_bond` | — | Возврат залога после успешной финализации |
| 7 | `void_market` | `reason_hash` | Только authority программы; аварийный выход |

### 3.4 CPI в pm-AMM

**Создание** (`create_market` → CPI):

```
pm_amm::initialize_market(market_id, end_ts, name, initial_price_bps)
  accounts: [authority(PDA, signer), market, yes_mint, no_mint, vault,
             collateral_mint, payer(user), token_program, system_program, rent, metadata…]
затем
pm_amm::deposit_liquidity(amount)
```

SDK-билдер `client.ix.initializeMarket({ authority, marketId, endTs, name, initialPriceBps })` принимает `authority` параметром — то есть PDA там поддерживается по замыслу. В Rust повторяем список аккаунтов из билдера и вызываем через `invoke_signed` с seeds `["authority", bump]`.

**Разрешение** (`finalize` → CPI). Внимание: `Verdict.outcome` (`0 = NO`,
`1 = YES`) инвертирован относительно `pm_AMM::Side` (`0 = Yes`, `1 = No`), см.
ADR-014; в CPI передаётся `1 - outcome`.

```
pm_amm::resolve_market(winning_side)
  требование pm-AMM: signer == market.authority
  наш вызов: invoke_signed с seeds ["authority", bump]
```

Это ключевая точка: pm-AMM сам проверяет подпись, наша программа её обеспечивает. **Никто, кроме Verdict, не может разрешить такой рынок.**

### 3.5 Диаграмма состояний

```
        create_market
              │
              ▼
           ┌──────┐   post_attestation    ┌──────────┐
           │ Open │ ────────────────────▶ │ Attested │
           └──────┘                       └────┬─────┘
              │                                │
              │ void_market                    ├── dispute (в окне) ──▶ ┌──────────┐
              ▼                                │                         │ Disputed │
           ┌──────┐                            │                         └────┬─────┘
           │ Void │                            │ finalize (окно истекло)     │ арбитраж (v2)
           └──────┘                            ▼                              ▼
                                          ┌───────────┐                  (ручное)
                                          │ Finalized │
                                          └───────────┘
```

## 4. Спецификация рынка

Спека живёт вне цепи (её адрес — хэш), on-chain хранится только `spec_hash`. Это позволяет менять формат без миграций и держать аккаунты маленькими.

```json
{
  "v": 1,
  "market": "<market PDA>",
  "question": "SOL-PERP funding >= 0.01%/8h at 2026-12-08T00:00:00Z?",
  "source": {
    "kind": "http-json",
    "url": "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT",
    "pick": "lastFundingRate",
    "scale": 100,
    "at": "2026-12-08T00:00:00Z"
  },
  "rule": { "op": "gte", "threshold": 0.01 },
  "disputeSecs": 3600
}
```

- Канонизация — **RFC 8785 (JCS)**, затем `sha256` от UTF-8.
- `reading` в аккаунте — `threshold`-совместимое целое (например, `-8` при `scale = 100` и `-0.08`).
- `evidence_hash` = `sha256(сырые байты ответа)`.

Golden-векторы обязаны совпадать в TypeScript и Go (для Gnome Tavern). Если JCS реализован по-разному — межъязыковая проверка ломается, поэтому векторы фиксируются в тестах с первого дня.

## 5. Поток одного рынка

```
T-1h   UI: create_market ──▶ pm-AMM initialize_market (authority = PDA)
                            └─ Spec{state: Open, resolve_at: T}
T-0:30 пользователи торгуют (swap) через pm-AMM
T      end_ts: торговля закрыта
T+Δ    keeper: GET source → raw bytes → evidence_hash
       keeper: post_attestation(reading, outcome, evidence_hash)
       state → Attested, posted_at = now
T+Δ+1h окно спора
       ├─ никто не спорит → finalize → CPI resolve_market(outcome)
       └─ спор → state Disputed → арбитраж (v2) / ручное решение
T+Δ+1h победители вызывают claim_winnings на pm-AMM
```

## 6. Доказательства и проверка

Keeper сохраняет сырой ответ в `evidence/<evidence_hash>.json` и публикует по стабильному URL. Проверка:

```bash
npx verdict verify ./specs/funding-sol-1208.json \
  --evidence ./evidence/<hash>.json \
  --attestation <pubkey>
```

Шаги: пересчитать `spec_hash` → сверить с аккаунтом; пересчитать `sha256(evidence)` → сверить; применить `rule` к `reading` → сверить `outcome`; проверить подпись аттестатора. Любой шаг может провалиться независимо — это и есть ценность.

## 7. Экономика залогов (MVP)

- Резолвер вносит `resolver_bond` при первой аттестации.
- Спорщик вносит `2 × resolver_bond`.
- Без спора: залог возвращается резолверу через `claim_bond`.
- Со спором: средства заморожены до арбитража. В MVP арбитраж — ручной, с мультисигом; в v2 — рынок pm-AMM на вопрос «аттестация верна?» (футархия, как принято у PREDICT).

## 8. Ошибки

`Unauthorized`, `MarketNotExpired`, `BeforeResolveAt`, `AlreadyAttested`, `DisputeWindowClosed`, `DisputeWindowOpen`, `AlreadyDisputed`, `WrongOutcome`, `InvalidSpecHash`, `BondTooSmall`, `InvalidState`, `InvalidDisputeWindow`.

## 9. Открытые вопросы (решить до E1.5)

1. **Что происходит при `Void`?** Предлагаю: рынок не разрешается, а `redeem_pair` позволяет выйти по 1:1 — это штатный механизм pm-AMM. Тогда `Void` просто запрещает `resolve_market`, а деньги не блокируются.
2. **Кто может аттестовать?** MVP — только `resolver`. v2 — любой с залогом (permissionless attestation), тогда цензуроустойчивость выше.
3. **Кто арбитр в MVP?** Мультисиг из 2 ключей (наш + партнёр). В демо не показываем — это слабое место, честно описать в README как v1-ограничение.
