# Документация Verdict

Проект: слой проверяемого разрешения рынков для pm-AMM на Solana.
**Статус на 6 декабря 2026:** продукт собран и живёт на devnet + Vercel; идёт финальная стадия сабмита.

---

## Если ты новый чат — начни здесь

1. [`../README.md`](../README.md) — суть проекта, live URL, статус, как запустить.
2. Этот файл — карта документов и текущее состояние.
3. [`04-development-plan.md`](04-development-plan.md) — фазы и **статус P4/P5**: что уже сделано и что осталось.
4. [`03-architecture.md`](03-architecture.md) — **раздел As-built**: фактические 5 инструкций, аккаунты, CPI.
5. [`06-operations.md`](06-operations.md) — тулчейн, env-файлы, RPC, Vercel, фаусеты, частые проблемы.
6. [`08-decisions.md`](08-decisions.md) — ADR-001…017.
7. [`../VERIFY.md`](../VERIFY.md) — как пересчитать живое разрешение одной командой.
8. [`demo-script.md`](demo-script.md) и [`submission.md`](submission.md) — видео и текст формы.

**Промпт для нового чата:**

> Проект Solana-Verdict: verifiable resolution layer для pm-AMM на Solana.
> Прочитай `README.md`, `docs/README.md`, `docs/04-development-plan.md` (раздел статуса),
> `docs/03-architecture.md` (раздел As-built), `docs/06-operations.md`,
> `docs/08-decisions.md`, `VERIFY.md`, `docs/demo-script.md`, `docs/submission.md`.
> Проект на стадии сабмита: программа на devnet, UI на Vercel, демо-сценарий и текст формы готовы.
> **Не начинай E0.1, не включай план B и не передеплой программу без необходимости.**
> Следующие шаги: записать видео ≤3 мин, вставить URL, отправить форму до 8 декабря 2026, 21:00 UTC.
> Секреты только в `.env.local` / `apps/web/.env.local` / `.toolchain`, не в git.

---

## Статус на 6 декабря 2026

| Артефакт | Состояние |
|---|---|
| Программа `verdict` | devnet `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`, **232 360 байт**, 5 инструкций: `create_market`, `deposit_liquidity`, `post_attestation`, `dispute`, `finalize` |
| Keeper + adapters | JCS/спеки/adapters/signed attestations/`verify` CLI; keeper разрешил `D7RxaG…` и `E79Fky…` |
| UI | live: <https://solana-verdict.vercel.app>; burner + sponsor + mUSDC-fallback; create/trade/resolve/dispute |
| Рынки | `HqSd4G…` finalized (NO), `C35S…` disputed, `D7RxaG…`/`E79Fky…` attested (keeper финализирует после окна) |
| Документы | README, VERIFY, demo-script, submission готовы; репозиторий public |
| Осталось | видео ≤3:00, traction-посты, форма сабмита — **до 8 декабря 2026, 21:00 UTC (22:00 CET)** |

---

## Порядок чтения (контекст и архив)

| # | Файл | Зачем |
|---|---|---|
| 00 | [hackathon-scan.md](00-hackathon-scan.md) | Архивный обзор хакатонов (ноябрь 2026) |
| 01 | [solana-plan-v1.md](01-solana-plan-v1.md) | Первая версия плана: выбор идеи, сравнение вариантов |
| 02 | [hackathon.md](02-hackathon.md) | Условия, призы, критерии судей, контакты |
| 03 | [architecture.md](03-architecture.md) | Аккаунты, инструкции, CPI, состояния; **сначала As-built** |
| **04** | **[development-plan.md](development-plan.md)** | **Фазы, задачи, гейты, DoD + статус P4/P5** |
| 05 | [cpi-spike.md](05-cpi-spike.md) | Runbook главного технического риска (история) |
| 06 | [operations.md](06-operations.md) | Тулчейн, devnet, env, Vercel, фаусеты, конвенции |
| 07 | [reuse-plan.md](07-reuse-plan.md) | Agent Arena и Gnome Tavern на том же ядре |
| 08 | [decisions.md](08-decisions.md) | Журнал архитектурных решений, ADR-001…017 |
| — | [cpi-accounts.md](cpi-accounts.md) | Карта аккаунтов pm-AMM и подписи CPI-спайка |
| — | [demo-script.md](demo-script.md) | Сценарий видео: тайминг, клики, английский voice-over |
| — | [submission.md](submission.md) | Текст формы, ссылки, чеклист перед сабмитом |

**Если читаешь только один файл — [`../README.md`](../README.md); затем статус в 04 и As-built в 03.**

---

## Что делать сейчас

1. Записать демо ≤3:00 по [`demo-script.md`](demo-script.md), загрузить unlisted, вставить URL в [`submission.md`](submission.md) и README.
2. Traction: X-тред, Solana Discord, Telegram PREDICT — живые рынки и `VERIFY.md`.
3. Отправить форму на hackathons.solana.com (трек Prediction Markets + bounty PREDICT pm-AMM) до дедлайна.
4. После сабмита — сохранить подтверждение и проверить live URL/видео в incognito.

---

## Правила ведения документации

- Меняется архитектурное решение → новая запись в `08-decisions.md`, старую не удалять.
- Меняется объём работ → правится `04-development-plan.md`, а не «забывается».
- Найден подводный камень → строка в `06-operations.md` («частые проблемы»).
- Документы на русском, код и комментарии на английском.
- Никаких секретов в репозитории: ключи только в `.env.local`, `apps/web/.env.local` и `.toolchain/` (все в `.gitignore`).

---

## Архив

`00-hackathon-scan.md` и `01-solana-plan-v1.md` — исходные материалы, оставлены
как история решений. Актуальное состояние — в README, 02–08 и `VERIFY.md`.
