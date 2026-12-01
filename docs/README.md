# Документация Verdict

Проект: слой проверяемого разрешения рынков для pm-AMM на Solana.
Хакатон: Perps and Prediction Markets, старт 1 декабря 2026, дедлайн ~8 декабря.

---

## Порядок чтения

| # | Файл | Зачем |
|---|---|---|
| 00 | [hackathon-scan.md](00-hackathon-scan.md) | Архивный обзор всех хакатонов (исходный материал, ноябрь 2026) |
| 01 | [solana-plan-v1.md](01-solana-plan-v1.md) | Первая версия плана: выбор идеи, сравнение вариантов |
| 02 | [hackathon.md](02-hackathon.md) | Условия, призы, критерии судей, контакты |
| 03 | [architecture.md](03-architecture.md) | Аккаунты, инструкции, CPI, состояния, ошибки |
| **04** | **[development-plan.md](development-plan.md)** | **Главный документ: фазы, задачи, гейты, DoD** |
| 05 | [cpi-spike.md](05-cpi-spike.md) | Runbook главного технического риска |
| 06 | [operations.md](06-operations.md) | Тулчейн, devnet, фаусеты, конвенции |
| 07 | [reuse-plan.md](07-reuse-plan.md) | Agent Arena и Gnome Tavern на том же ядре |
| 08 | [decisions.md](08-decisions.md) | Журнал архитектурных решений |

**Если читаешь только один файл — читай `04-development-plan.md`.**

---

## Статус на 29 ноября 2026

| Артефакт | Состояние |
|---|---|
| Исследование площадок, выбор хакатона | готово |
| Концепция и архитектура | готово |
| План разработки и разбивка задач | готово |
| Скаффолд монорепозитория | готово (конфиги, типы, скелеты) |
| Тулчейн Solana/Anchor | готово: Agave 4.4.2 + Anchor 1.2.2 в `.toolchain/` (`source scripts/env.sh`) |
| Карта аккаунтов CPI pm-AMM | готово: [`cpi-accounts.md`](cpi-accounts.md) |
| Программа `verdict` на devnet | `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`, 232 208 байт (create/attest/dispute/finalize + deposit_liquidity) |
| CPI-спайк (G0) | **пройден на devnet 29.11.2026**: [create](https://solscan.io/tx/2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP?cluster=devnet) → [resolve](https://solscan.io/tx/Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9?cluster=devnet), `authority = PDA`, `resolved = true` |
| Keeper + adapters | готово: JCS/спеки/адаптеры, keeper-цикл (аттестация + финализация), `verify` CLI |
| UI | следующий шаг |

Что уже проверено вживую: SDK `@pm-amm/sdk` v0.2.0, devnet-константы, фаусет,
`initialize_market` принимает `authority` параметром, `resolve_market` требует
подписи `market.authority`. Этого достаточно, чтобы считать план A реалистичным,
но недостаточно, чтобы считать его доказанным — это и делает спайк.

---

## Как продолжить в новом чате

Скопируй в начало диалога:

> Проект: Solana-Verdict, папка `/Users/werewolf/Apps/Blockchain/Solana-Verdict`.
> Прочитай `docs/README.md`, `docs/04-development-plan.md` и `docs/05-cpi-spike.md`.
> Начинай с задачи E0.1 (установка Solana CLI и Anchor), затем E0.2–E0.4.
> Работай по плану, после каждого гейта обновляй `docs/08-decisions.md`.
> Если CPI-спайк не проходит до конца дня — переключайся на план B, не тратя время.

---

## Первые три шага

1. **E0.1** — установить Solana CLI и Anchor, проверить `solana -V` и `anchor -V`. ✅
2. **E0.2** — devnet-кошелёк и SOL: ✅ `9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS`
   (пополнен, после деплоя осталось ~1.73 SOL).
3. **E0.4** — CPI-спайк: ✅ devnet, рынок с `authority = PDA` разрешён от PDA.

G0 пройден — можно начинать P1 (ядро программы).

---

## Правила ведения документации

- Меняется архитектурное решение → новая запись в `08-decisions.md`, старую не удалять.
- Меняется объём работ → правится `04-development-plan.md`, а не «забывается».
- Найден подводный камень → строка в `06-operations.md` («частые проблемы»).
- Документы на русском, код и комментарии на английском.
- Никаких секретов в репозитории: ключи только в `keys/`, она в `.gitignore`.

---

## Архив

`00-hackathon-scan.md` и `01-solana-plan-v1.md` — исходные материалы, оставлены
как история решений. Ссылки внутри них ведут на файлы из другой папки и могут
не открываться; актуальное состояние — в документах 02–08.
