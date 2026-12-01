# Журнал решений (ADR)

Короткие записи: что решили, почему, что это блокирует. Обновлять по ходу.

---

## ADR-001. Authority рынка = PDA программы Verdict

**Статус:** подтверждено на devnet 29.11.2026 (E0.4 и E0.5 закрыты).
**Дата:** 29.11.2026

**Контекст.** pm-AMM разрешает рынок ключом `market.authority`. Если это кошелёк — доверие к разрешению равно доверию к человеку.

**Решение.** Создавать рынки через CPI из нашей программы, передавая `authority = PDA(["authority"])`. Разрешать — тоже через CPI с `invoke_signed`.

**Последствия.**
- (+) Разрешение нельзя обойти: только код Verdict.
- (+) Глубина интеграции — максимальная, это ядро нарратива.
- (−) Требует точного совпадения account list в CPI; риск отладки.
- (−) Если не заработает — план B (см. ADR-006).

**Проверка:** E0.4, критерии в `05-cpi-spike.md`.

**Результат E0.4 (29.11.2026).** Программа `verdict` (139 568 байт) собрана
Anchor 1.2.2 и задеплоена на локальный валидатор, куда клонированы **реальные
devnet-аккаунты** pm-AMM (`GV1F…`), Metaplex и mUSDC. Оба шага прошли:

| Шаг | Результат | Подпись |
|---|---|---|
| `spike_create` → CPI `initialize_market` | `Market.authority = AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN` (PDA), рынок `8WNJsxVWSZXuyETkFLe43UP1bYfxHMCcxu1s1NKaQg66` | `2hHzsRVZw76wUZ6LBEvttqbcwoM8QB7Qf1K3FMgaMuspoTJYzsXGbZBGoXfLgb4zmeLaNTdgr6wn5UHdKe1PAiPz` |
| `spike_resolve` → CPI `resolve_market` | `resolved = true`, `winning_side = 1` (YES) | `2c5LiCUCrPZNxikTm2rp7cZ9yi29N7LoACHqQecRZVuVas1tJ1FuDoXDayjRgg9NeucbRuXLQQbtd7PtKB9FarjT` |

CPI-цепочка в логах: `Verdict → pm-AMM InitializeMarket → Metaplex
CreateMetadataAccountV3`. Проверка `market.authority == signer` выполняется
самим pm-AMM, то есть обойти Verdict нельзя. Детали — `docs/cpi-accounts.md`.

**Devnet-прогон (29.11.2026, 14:27–14:33 UTC).** Тот же код задеплоен и прогнан
на devnet с реальной программой pm-AMM:

| Шаг | Подпись / адрес | Результат |
|---|---|---|
| Деплой `verdict` | `3zVxTmQVG4C5XG9cFtWAngz4tWtm3ibNx6sEg75A79QNqFqHwdQ7aEU9NiGKxtEorfMmxGnKSsEyBCZpPjQQx2gg` | программа `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`, 139 568 байт |
| `spike_create` | [`2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP`](https://solscan.io/tx/2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP?cluster=devnet) | рынок `3NMQWNerfVzb2BfJ7PoUmS1Eg1QuAyd7wQGsMbduFoan`, `Market.authority = AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN` (PDA) |
| `spike_resolve` | [`Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9`](https://solscan.io/tx/Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9?cluster=devnet) | `resolved = true`, `winning_side = 1` (YES), лог pm-AMM `winning_side=Yes` |

01.12.2026 программа на том же program id обновлена до продуктовой версии
(P1, 214 416 байт); спайк-инструкции из неё удалены, исторические подписи
остаются валидными для старого байткода.

DoD E0.4 выполнен полностью: обе подписи в explorer, `Market.authority == PDA`,
`resolved == true`, скрипт воспроизводится одной командой
(`scripts/spike/devnet.sh`). **План A выбран, план B не активируется.**

---

## ADR-002. Только devnet, без mainnet

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** На mainnet тот же program ID, но реальные USDC. Время ограничено неделей.

**Решение.** Строим и демонстрируем на devnet. В README явно: mainnet-ready, отличие только в mint и RPC.

**Последствия.** (+) Безопасно, быстро, фаусет бесплатный. (−) Часть судей может считать devnet «не настоящим» — компенсируем честной формулировкой и ссылкой на одинаковый program ID.

---

## ADR-003. Спецификация — вне цепи, on-chain только хэш

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** `Market.name` в pm-AMM — 64 байта, места под спеку нет. Свои аккаунты дорогие.

**Решение.** Спека живёт как JSON по адресу-хэшу; on-chain хранится `spec_hash: [u8;32]`.

**Последствия.** (+) Гибко, дёшево, формат можно менять. (−) Нужен стабильный хостинг доказательств (папка `evidence/` в репозитории + приложение).

---

## ADR-004. Канонизация — RFC 8785 (JCS) + sha256

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** Хэш должен совпадать в TypeScript, Rust и Go.

**Решение.** JCS как единственный способ сериализации; golden-векторы в тестах с первого дня.

**Последствия.** (+) Межъязыковая проверка работает. (−) Нужна аккуратная реализация чисел (float) — фиксируем числа как строки в спеке, где возможно.

---

## ADR-005. Доказательство адресуется хэшем

**Статус:** принято
**Дата:** 29.11.2026

**Решение.** `evidence_hash = sha256(сырые байты ответа)`. Файл кладём в `evidence/<hash>.json`, публикуем по стабильному URL.

**Последствия.** (+) Проверка тривиальна: скачать, посчитать, сравнить. (−) Нужно следить за доступностью файлов; в v2 — Arweave/IPFS.

---

## ADR-006. План B, если CPI не подтвердится

**Статус:** условное
**Дата:** 29.11.2026

**Решение.** Если E0.4 провален: рынки создаёт пользователь, `authority` — сервисный ключ; наша программа хранит спеку/аттестации/споры, разрешение подписывает keeper.

**Последствия.** (+) Гарантированно рабочий продукт. (−) Теряется «нельзя обойти код»; нарратив смещается на «прозрачное и проверяемое разрешение».

**Триггер:** 30 ноября, 20:00, если `spike_resolve` не проходит.

---

## ADR-007. Reactive пропускаем

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** Дедлайн 5 декабря, приз $5 500, пик работы по Solana.

**Решение.** Не участвуем. Тезу переносим в Agent Arena (11 декабря), где она ложится точнее и времени больше.

**Последствия.** (−) Минус один сабмит. (+) Фокус на $101k и $7 250.

---

## ADR-008. Монорепозиторий на pnpm

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** Нужно переиспользовать ядро между Solana-продуктом, keeper'ом и будущими хакатонами.

**Решение.** pnpm workspaces: `packages/core`, `keeper`, `apps/web`, `programs/verdict`.

**Последствия.** (+) Один `pnpm -r build`, общие типы. (−) Первичная настройка дольше, чем один package.json.

---

## ADR-009. Authority PDA — системный аккаунт без данных

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** `initialize_market` в pm-AMM принимает `authority` как `Signer` и
как **плательщика ренты** для рынка, обоих минтов, vault и двух
metadata-аккаунтов. System Program не может списать lamports с аккаунта,
которым владеет наша программа, поэтому PDA с данными (`Account<Authority>` из
`03-architecture.md`) в роли плательщика не работает.

**Решение.** Адрес `PDA(["authority"])` остаётся, но **не инициализируется**
аккаунтом с данными. Перед CPI программа переводит на него lamports обычным
system transfer (с запасом ~0.06 SOL, остаток возвращается в `create_market` на
этапе E1.2). Bump хранится в `Spec`, а не в отдельном аккаунте.

**Последствия.**
- (+) Работает с pm-AMM без патчей; PDA остаётся единственным authority рынка.
- (+) Меньше аккаунтов и ренты.
- (−) `03-architecture.md` §3.1 нужно читать с этой поправкой: аккаунта
  `Authority` в модели нет.
- (−) Нужно следить за балансом PDA: без lamports `initialize_market` упадёт.

---

## ADR-010. Anchor 1.2.2 + Agave 4.4.2, тулчейн внутри репозитория

**Статус:** принято
**Дата:** 29.11.2026

**Контекст.** В окружении стоит Agave 4.4.2 и Anchor 1.2.2 (репозиторий
`otter-sec/anchor`, релизы — готовые бинарники). Скелет программы был написан
под `anchor-lang 0.31.1` и никогда не компилировался: в нём конфликтовали имена
`Dispute` (аккаунт и контекст). Плюс песочница DSH запрещает запись вне
репозитория, а тулчейн и `cargo-build-sbf` пишут в `$HOME`.

**Решение.**
- `anchor-lang = "1.2.2"`, Agave 4.4.2, platform-tools v1.57 (Rust 1.95).
- Тулчейн, `CARGO_HOME`, `RUSTUP_HOME` и кошелёк — в `.toolchain/` (gitignored);
  активация через `source scripts/env.sh`.
- Anchor ставится бинарником с GitHub Releases, без `avm` (у релизов нет
  `.tar.gz`-ассетов, на которые рассчитывает avm).

**Последствия.**
- (+) Сборка воспроизводится в песочнице; версии зафиксированы.
- (+) Скелет заменён на компилируемый спайк; дизайн P1 остаётся в `03-architecture.md`.
- (−) На другой машине нужен либо такой же `.toolchain`, либо обычная установка
  тех же версий (см. `06-operations.md` §2).

---

## ADR-011. create_market: market_id, resolver = payer, залоги в escrow

**Статус:** принято (P1)
**Дата:** 01.12.2026

**Контекст.** В `03-architecture.md` сигнатура `create_market` не содержала
`market_id`, а `Spec` — `resolver_bond`. На практике:
- pm-AMM выводит адрес рынка из `market_id` (`["market", u64_le]`), без него CPI
  невозможен;
- в MVP нет отдельного ключа резолвера: аттестацию и финализацию делает тот, кто
  создал рынок (keeper = тот же ключ);
- залоги нужно где-то хранить: отдельный системный PDA `["escrow", market]`
  дешевле аккаунта с данными.

**Решение.**
- `create_market(market_id, spec_hash, name, end_ts, initial_price_bps,
  resolve_at, dispute_secs, resolver_bond)`.
- `spec.resolver = payer` (MVP; в v2 — отдельный аргумент).
- `resolver_bond > 0`: резолвер вносит его в `post_attestation`, спорщик — `2×`
  в `dispute`; `finalize` возвращает залог резолверу; при споре средства
  заморожены до ручного арбитража (v2).
- Escrow — системный PDA `["escrow", market]` без данных.

**Последствия.**
- (+) Полный цикл работает end-to-end: create → attest → dispute/finalize.
- (+) Остаток ренты с authority-PDA сразу возвращается создателю.
- (−) Ключ создателя = резолвер: для демо ок, для v2 нужен отдельный resolver.
- (−) Спорные залоги в MVP заморожены навсегда (арбитража нет) — честно
  описать в README.

---

## ADR-012. deposit_liquidity: клиент финансирует ATA PDA, программа платит ренту LP

**Статус:** принято (P1, E1.2)
**Дата:** 01.12.2026

**Контекст.** pm-AMM `deposit_liquidity` требует `signer` = authority,
`user_collateral.owner == signer` и создаёт `lp_position` с `payer = signer`.
То есть PDA нужен собственный ATA для mUSDC и lamports на ренту LP-позиции.
Плюс `DepositLiquidity` в pm-AMM тяжёлый: ~365k compute units.

**Решение.**
- Клиент создаёт ATA PDA (idempotent) и переводит на него mUSDC до вызова.
- `deposit_liquidity(amount)` в Verdict проверяет PDA, ATA, vault и LP-PDA,
  пополняет PDA на 0.06 SOL, делает CPI `deposit_liquidity` через
  `invoke_signed`, затем возвращает остаток lamports плательщику.
- Клиент ставит compute unit limit 900k на транзакцию депозита.

**Последствия.**
- (+) Рынок становится торгуемым; LP-позиция принадлежит PDA, не человеку.
- (+) Никаких доверенных ключей в депозите — всё подписывает программа.
- (−) Создание рынка с ликвидностью — две транзакции (ATA+transfer, затем
  Verdict deposit); можно батчить в одну с compute budget.
- (−) В MVP плательщик = создатель рынка; в v2 — отдельный funder.

---

## ADR-013. Reading в микроединицах, verify пересчитывает его из evidence

**Статус:** принято (P2)
**Дата:** 01.12.2026

**Контекст.** `reading` в `Attestation` — i64, а `rule.threshold` в спеке —
человеческое число (0.01 = 0.01%). Сравнивать float на разных языках нельзя,
а верить чтению keeper'а при проверке бессмысленно.

**Решение.**
- `reading = round(normalizedValue * 1_000_000)` (микроединицы), порог —
  `round(threshold * 1_000_000)`; сравнение целочисленное.
- `verifyResolution` парсит сырой ответ из evidence заново (по `source.kind`,
  `pick`, `scale`), пересчитывает `reading` и `outcome` и сверяет их с
  аттестацией. Keeper'у не нужно доверять.
- Golden-вектор спеки (sha256 JCS) зафиксирован в
  `packages/core/test/fixtures.ts` для TS и будущего Go-порта.

**Последствия.**
- (+) Одинаковый результат в TS/Rust/Go; проверка воспроизводима по одним байтам.
- (+) Проверяются пять независимых вещей: spec hash, evidence hash, reading,
  outcome, подпись.
- (−) Спека должна описывать источник так, чтобы его можно было перечитать
  (URL + pick + scale); для pyth нужен API key Hermes.

---

## ADR-014. Outcome mapping: Verdict 0/1 (NO/YES) ↔ pm-AMM Side 0/1 (YES/NO)

**Статус:** принято ( исправление бага, найденного 01.12.2026 )
**Дата:** 01.12.2026

**Контекст.** В Verdict `outcome = 1`, если правило выполнено (YES), и `0` для
NO. В pm-AMM `enum Side { Yes, No }`, то есть `Yes = 0`, `No = 1`. В первой
версии `finalize` передавал байт outcome в pm-AMM напрямую, и YES разрешался как
NO. Баг нашёлся на keeper-демо: аттестация `outcome=1`, а рынок получил
`winning_side=2` (NO).

**Решение.** В `finalize` передавать `1 - attestation.outcome`.
Инвариант: Verdict `outcome`: `0 = NO`, `1 = YES`; pm-AMM `Side`: `0 = Yes`,
`1 = No`.

**Последствия.**
- (+) Рынок разрешается в правильную сторону.
- (−) Нужен регрессионный тест: e2e `happy` проверяет `winning_side = 1` при
  `outcome = 1`; keeper-демо проверяет то же на реальном рынке.
