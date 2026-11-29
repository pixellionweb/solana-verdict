# Границы хакатона: что сделано до старта, а что в хакатоне

Хакатон: Solana «Perps and Prediction Markets», старт **1 декабря 2026**,
дедлайн ~8 декабря. Этот файл — честная декларация pre-existing work для судей
и для формы сабмита. История git не переписывается.

## До старта (29 ноября 2026, тег `pre-hackathon`)

| Артефакт | Где | Статус |
|---|---|---|
| Исследование площадок, выбор хакатона | `docs/00`, `docs/01`, `docs/02` | готово |
| Архитектура, план, ADR | `docs/03`, `docs/04`, `docs/08` | готово |
| CPI-runbook и операции | `docs/05`, `docs/06` | готово |
| Скаффолд монорепозитория | конфиги, скелеты `packages/core`, `keeper`, `apps/web` | готово |
| Тулчейн | Solana 4.4.2, Anchor 1.2.2, `.toolchain/` + `scripts/env.sh` (E0.1) | готово |
| CPI-спайк (E0.4) | минимальная программа `programs/verdict`, рынок с `authority = PDA`, разрешение от PDA — локально и на devnet | готово |
| Карта аккаунтов CPI | [`cpi-accounts.md`](cpi-accounts.md) | готово |

Devnet-доказательство спайка:

- программа `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ`;
- [create](https://solscan.io/tx/2KyWrDH9FMtoaAsnAnebp5LJquPdczc9okz6U2R8jEdNAdBrfGfMsfqoiUR2Qx2X58Dujssk5hTfMYnAt1oXS8EP?cluster=devnet)
  с `Market.authority = AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN` (PDA);
- [resolve](https://solscan.io/tx/Gyv8KWVqFvsZG8cPJKWemnNGGurXd9tVEPFnJSCzCoAYtVsw7dNW8u7JZ4rZfTFrVFwm7PHLmusTNU3nTFXzGe9?cluster=devnet)
  от того же PDA: `resolved = true`, `winning_side = YES`.

**Чего в pre-hackathon нет:** продуктовой логики `Spec` / `Attestation` /
`Dispute` / `finalize`, keeper'а, адаптеров метрик, `verdict verify`, web UI,
воркеров споров. Это — объём P1–P5 и он пишется в хакатоне.

## В хакатоне (1–8 декабря, тег `hackathon-start` на 1 декабря)

- **P1** — ядро программы: аккаунты, `create_market`, `post_attestation`,
  `dispute`, `finalize` через CPI, события, тесты (E1.1–E1.7).
- **P2** — `@verdict/core`: JCS-канонизация, спека, адаптеры Pyth/Binance,
  подписи, keeper, CLI `verdict verify` (E2.1–E2.8).
- **P3** — web UI: создание, торговля, страница разрешения, burner-кошелёк
  (E3.1–E3.5).
- **P4** — окно спора, залоги, сидинг рынков, README/VERIFY, деплой (E4.1–E4.4).
- **P5** — демо-видео, traction, сабмит (E5.1–E5.4).

## Как это видно в истории

- тег `pre-hackathon` — состояние на 29.11.2026 (этот файл включён);
- тег `hackathon-start` — состояние на 1.12.2026, после старта;
- после старта — мелкие коммиты и PR по задачам (`feat(program): ...`,
  `feat(keeper): ...`), чтобы было видно, что именно построено в хакатоне.

## Disclosure для формы сабмита

Если форма спросит про pre-existing code: **да**, использованы собственные
документация, скаффолд и CPI-спайк, сделанные до старта; сторонний
open-source — `@pm-amm/sdk`, Anchor, `@solana/web3.js`, SPL Token; продуктовый
код P1+ написан в период хакатона. Ссылки на подписи спайка — в
[`cpi-accounts.md`](cpi-accounts.md), решение — ADR-001 в
[`08-decisions.md`](08-decisions.md).

## Чего мы не делаем

- не переписываем даты коммитов, не скрываем историю, не делаем force-push
  «для красоты»;
- не выдаём спайк за продуктовый код: это доказательство гипотезы, а не MVP;
- не удаляем тег `pre-hackathon` после старта.
