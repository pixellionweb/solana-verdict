# Операции: окружение, devnet, инструменты

## 1. Что уже есть на машине

| Инструмент | Версия | Статус |
|---|---|---|
| Node | v25.1.0 | есть, но для Anchor-клиента лучше Node 22 LTS (см. `.nvmrc`) |
| pnpm | 11.0.3 | есть |
| Rust / Cargo | 1.95.0 | есть |
| Solana CLI | 4.4.2 (Agave) | установлен в `.toolchain/` |
| Anchor CLI | 1.2.2 | установлен в `.toolchain/bin` |
| SBF platform-tools | v1.57 (Rust 1.95.0) | скачивается автоматически при `anchor build` |

E0.1 закрыт 29.11.2026. Тулчейн живёт **внутри репозитория** (`.toolchain/`,
в `.gitignore`) из-за песочницы DSH — см. §2.1.

## 2. Установка тулчейна

Фактически выполненные команды (29.11.2026):

```bash
# Solana CLI: установщик принимает release позиционным аргументом
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)" -- stable \
  -d "$PWD/.toolchain/solana" --no-modify-path
# → solana-cli 4.4.2

# Anchor: в этой экосистеме релизы — готовые бинарники (не .tar.gz),
# поэтому avm не используется; берём бинарник нужной версии напрямую
curl -sSfL https://github.com/otter-sec/anchor/releases/download/v1.2.2/anchor-1.2.2-aarch64-apple-darwin \
  -o .toolchain/bin/anchor && chmod +x .toolchain/bin/anchor
# → anchor-cli 1.2.2
```

`cargo install avm` + `avm install` в этом окружении не подходит: у релизов
нет `.tar.gz`-ассетов, на которые рассчитывает avm.

Проверка: `solana -V`, `anchor --version`, `rustc -V` (1.95.0), `anchor build`.

## 2.1. Локальный тулчейн и песочница

Песочница DSH разрешает запись только внутри репозитория, поэтому Solana,
Anchor и `platform-tools` лежат в `.toolchain/` (каталог в `.gitignore`), а
`HOME`, `CARGO_HOME`, `RUSTUP_HOME` перенаправлены туда скриптом:

```bash
source scripts/env.sh      # обязательно перед solana/anchor/pnpm-командами
```

Что делает `scripts/env.sh`:
- `PATH` → `.toolchain/bin`, `.toolchain/solana/active_release/bin`, `.toolchain/cargo/bin`;
- `HOME` → `.toolchain/home` (там `~/.config/solana/id.json` и кэш Solana);
- `CARGO_HOME` → `.toolchain/cargo`, `RUSTUP_HOME` → `.toolchain/rustup`
  (симлинки на реальные toolchains в `~/.rustup` + локальный `settings.toml`);
- `ANCHOR_PROVIDER_URL=devnet`, `ANCHOR_WALLET=<локальный HOME>/.config/solana/id.json`.

Кошелёк спайка: `.toolchain/home/.config/solana/id.json`, адрес
`9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS`. В git не попадает: `.toolchain/`
целиком игнорируется.

Если нужен «обычный» тулчейн на машине — установить те же версии в `$HOME`
и работать без `env.sh`; на код и `Anchor.toml` это не влияет.

## 3. Известная проблема: npm-кэш

На машине `~/.npm` содержит файлы, принадлежащие root, из-за чего любой `npm i` падает с `EPERM`.

**Быстрое решение (без sudo):**
```bash
npm i <pkg> --cache /tmp/npmcache
# или один раз:
npm config set cache /tmp/npmcache
```

**Полное решение:**
```bash
sudo chown -R 501:20 ~/.npm
```

Пока проблема не решена — в `pnpm` её нет (свой store), поэтому для проекта используем pnpm, а npm только для разовых скриптов.

## 4. Devnet

```bash
solana config set --url devnet
solana-keygen new --outfile ~/.config/solana/id.json
solana address && solana balance
```

Нужно ≥ 3 SOL на деплой программы.

**Фаусеты:**
1. `solana airdrop 2` — часто rate limit;
2. https://faucet.solana.com;
3. `POST https://pm-amm-devnet.vercel.app/api/faucet` с `{"wallet":"<pubkey>"}` → 1000 mUSDC + немного SOL, но у него **дневной лимит** (429);
4. fallback приложения: `POST /api/faucet` с `{"wallet":"<pubkey>"}` → 100 mUSDC со спонсорского ATA (проверка баланса, 60 с на адрес);
5. Discord хакатона.

**Деплой Verdict на devnet (29.11.2026):**

| | |
|---|---|
| Program ID | `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ` |
| ProgramData | `9NQsUvmystdytLNz8WrvNmdvYDXL6gxv1rdez3nJpv4z` |
| Upgrade authority / fee payer | `9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS` |
| Размер | 139 568 байт |
| Deploy signature | `3zVxTmQVG4C5XG9cFtWAngz4tWtm3ibNx6sEg75A79QNqFqHwdQ7aEU9NiGKxtEorfMmxGnKSsEyBCZpPjQQx2gg` |

Передеплой/апгрейд:

```bash
source scripts/env.sh
anchor build
solana program deploy target/deploy/verdict.so --url devnet \
  --program-id target/deploy/verdict-keypair.json
```

Ключ программы — `target/deploy/verdict-keypair.json` (gitignored); резервная
копия в `.toolchain/keys/verdict-program.json`. Без него передеплой на тот же
адрес невозможен — не удалять `target/deploy/`.

**Девнет-константы pm-AMM:**

| | |
|---|---|
| Program ID | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| mUSDC mint | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 decimals) |
| RPC | `https://api.devnet.solana.com` (только для отладки) |

## 5. Переменные окружения

`.env.local` (в `.gitignore`):

```bash
SOLANA_RPC_URL=https://api.devnet.solana.com
PM_AMM_PROGRAM_ID=GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y
PM_AMM_COLLATERAL_MINT=3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ
VERDICT_PROGRAM_ID=
RESOLVER_KEYPAIR=./keys/resolver-devnet.json
KEEPER_POLL_SECS=15
PYTH_HERMES_URL=https://hermes.pyth.network
PYTH_SOL_USD_FEED=ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d
BINANCE_FUNDING_URL=https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT
```

`keys/` целиком в `.gitignore`. В демо ключи не показывать.

## 6. Полезные команды

```bash
anchor build                 # сборка программы
anchor keys list             # program id
anchor test                  # тесты на локальном валидаторе
anchor deploy --provider.cluster devnet

pnpm -r build                # сборка всех пакетов
pnpm e2e                     # полный цикл на devnet
pnpm keeper                  # запуск keeper'а
```

Локальный валидатор с клоном pm-AMM (если понадобится офлайн-тест):

```bash
solana-test-validator \
  --clone GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y \
  --clone 3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ \
  --url devnet --reset
```

## 7. Соглашения репозитория

- Ветки: `main` (рабочее), `feat/<кратко>`; мерж через PR даже соло — история читается судьями.
- Коммиты: `feat(program): cpi resolve`, `fix(keeper): retry on 429`, `docs: cpi accounts map`.
- Язык кода и комментариев — английский; документация — русский.
- Никаких секретов в git; проверка перед push: `git grep -i "private" -- keys .env`.
- Каждый PR — с описанием «что проверено и как».

## 8. Частые проблемы

| Симптом | Причина | Решение |
|---|---|---|
| `EPERM` при `npm i` | root-файлы в `~/.npm` | `--cache /tmp/npmcache` или chown |
| `anchor: command not found` | avm PATH | `export PATH="$HOME/.avm/bin:$PATH"` |
| `AccountNotEnoughKeys` в CPI | неверный список аккаунтов | сверить с `client.ix.*` (§5 спайка) |
| `Signature verification failed` | PDA не передан как signer | `invoke_signed` с seeds, флаг `is_signer` |
| Airdrop rate limit | публичный фаусет | faucet.solana.com, фаусет pm-AMM, Discord |
| Таймауты на e2e | публичный RPC | OrbitFlare Developer plan |
| `end_ts` отклонён | минимум 300 секунд | создавать рынки заранее |
| `could not create link … .rustup/toolchains/…` | `cargo-build-sbf` пишет в `RUSTUP_HOME` | `source scripts/env.sh` (локальный `RUSTUP_HOME`) |
| `gossip_addr bind_to port 8000: Address already in use` | порт 8000 занят чужим процессом | `solana-test-validator --gossip-port 18000 --rpc-port 18899 --faucet-port 19900 --dynamic-port-range 18000-18100` |
| `anchor init` падает на `cargo metadata` (rustup 1.89) | шаблон Anchor 1.2.2 пинит Rust 1.89 | не использовать `anchor init`; проект уже есть, сборка идёт на Rust 1.95 |
| pm-AMM faucet 429 (daily cap) | `/api/faucet` переводит 100 mUSDC со спонсорского ATA; держите mUSDC на спонсоре |
| new file in `public/specs` отдаёт 404 | `next start` кэширует список public-файлов на старте | перезапустить web-сервер после добавления спеки |
| `exceeded CUs meter` на `deposit_liquidity` | pm-AMM DepositLiquidity ~365k CU | `ComputeBudgetProgram.setComputeUnitLimit({ units: 900_000 })` |
| `error[E0433]: cannot find rent in sysvar` | в Anchor 1.x/solana-program 3.x нет модуля `sysvar::rent` | использовать константу `SysvarRent111111111111111111111111111111111` |

## 9. Keeper

Keeper сканирует `Spec`-аккаунты программы, матчит `spec_hash` со файлами в
`specs/`, в момент `resolve_at` читает метрику, сохраняет сырой ответ в
`evidence/<sha256>.json`, подписывает аттестацию и публикует её on-chain, затем
финализирует рынок после окна спора.

```bash
source scripts/env.sh
pnpm keeper                    # запуск (по умолчанию poll 15s)
SOLANA_RPC_URL=... pnpm keeper # другой RPC
```

Переменные: `RESOLVER_KEYPAIR` (по умолчанию `ANCHOR_WALLET`), `KEEPER_POLL_SECS`,
`VERDICT_SPECS_DIR`, `VERDICT_EVIDENCE_DIR`. Keeper никогда не финализирует
рынок, для которого у него нет файла спеки.

Проверка доказательства:

```bash
pnpm verify specs/<spec>.json evidence/<hash>.json evidence/<hash>.attestation.json
```

`pyth` требует `PYTH_API_KEY` (Pyth Core, Bearer; публичный Hermes без ключа
отдаёт 401). URL спеки — `https://pyth.dourolabs.app/hermes`.

## 10. Web UI

```bash
source scripts/env.sh
pnpm --filter @verdict/web dev        # dev server
pnpm --filter @verdict/web build      # production build
ANCHOR_WALLET="$HOME/.config/solana/id.json" pnpm --filter @verdict/web start -p 3100
```

Переменные: `NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_VERDICT_PROGRAM_ID`,
`SOLANA_RPC_URL` (серверный RPC), `ANCHOR_WALLET`/`SPONSOR_SECRET` (спонсор),
`PYTH_API_KEY`, `VERDICT_EVIDENCE_DIR`.

Демо-флоу: посетитель открывает сайт → burner создаётся в localStorage →
`/api/sponsor` даёт 0.15 SOL → внешний pm-AMM-фаусет даёт 1000 mUSDC, а при его
дневном лимите `/api/faucet` переводит 100 mUSDC со спонсорского ATA → он
торгует на засеянных рынках. Серверный ключ используется только для sponsor-перевода;
приватный ключ никогда не попадает в браузер. Это devnet-only механизм.

## 11. Файлы окружения и RPC-провайдеры

Два разных файла, оба в `.gitignore`:

| Файл | Кто читает |
|---|---|
| `apps/web/.env.local` | Next.js: серверные API-роуты, а `NEXT_PUBLIC_*` вшиваются в клиентский бандл при сборке |
| `.env.local` (корень репозитория) | `scripts/env.sh` → keeper и все `pnpm exec tsx`-скрипты |

### OrbitFlare

Для **devnet** у OrbitFlare отдельный endpoint:

```
https://devnet.rpc.orbitflare.com?api_key=<LICENSE_KEY>
```

(его genesis — `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`). Региональные
хосты `fra/ams/ny/...rpc.orbitflare.com` — это **mainnet**
(`5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`) и для devnet-проекта не
подходят; часть регионов может не входить в лицензию (`-32404`). Ключ должен
быть в режиме **API Key Only** (Dashboard → Licenses → Authentication Mode) —
IP Whitelist не годится для ноутбука/Vercel. Альтернатива передаче ключа —
заголовок `x-api-key`.

```bash
# apps/web/.env.local — серверная часть (API routes)
SOLANA_RPC_URL=https://devnet.rpc.orbitflare.com?api_key=YOUR_KEY

# apps/web/.env.local — браузер (ключ сюда не ставим: NEXT_PUBLIC виден всем)
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_VERDICT_PROGRAM_ID=9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ
```

> ⚠️ `NEXT_PUBLIC_*` попадает в бандл и виден любому в DevTools. Для публичного
> деплоя надёжнее оставить браузер на публичном RPC, а ключевой OrbitFlare URL
> держать только в `SOLANA_RPC_URL` (сервер). После изменения `NEXT_PUBLIC_*`
> нужна пересборка: `pnpm --filter @verdict/web build`.

```bash
# .env.local в корне — keeper и скрипты
SOLANA_RPC_URL=https://devnet.rpc.orbitflare.com?api_key=YOUR_KEY
PYTH_API_KEY=YOUR_PYTH_KEY
```

`scripts/env.sh` подхватывает корневой `.env.local` автоматически.

### Pyth Hermes

С Pyth Core (август 2026) Hermes требует ключ: `Authorization: Bearer <key>`.
Ключ выдаётся в [Pyth Terminal](https://pythdata.app) (есть бесплатный trial;
trial-тариф может отвечать `429`, это лимит, а не неверный ключ). Проверка:
`pnpm exec tsx scripts/pyth-smoke.ts`.
Укажите `PYTH_API_KEY` в `apps/web/.env.local` (для `/api/metric`) и в корневом
`.env.local` (для keeper). В спеке используйте URL
`https://pyth.dourolabs.app/hermes` — адаптер добавит `/v2/...`.

### Vercel

Vercel не читает `.env.local`; переменные задаются в
**Project → Settings → Environment Variables**:

| Переменная | Значение |
|---|---|
| `SPONSOR_SECRET` | JSON-массив keypair'а спонсора (содержимое `id.json`), **secret** |
| `SOLANA_RPC_URL` | `https://devnet.rpc.orbitflare.com?api_key=...` (devnet; mainnet-регионы не подходят) |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | публичный devnet RPC (или прокси) |
| `NEXT_PUBLIC_VERDICT_PROGRAM_ID` | `9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ` |
| `PYTH_API_KEY` | если используются pyth-рынки |

`/api/faucet` использует mUSDC на спонсорском ATA; держите его пополненным.
Секреты с префиксом `NEXT_PUBLIC_` не задавать.

**Настройки деплоя:** Root Directory — `apps/web`, Framework — Next.js.
Установка идёт из корня pnpm-workspace (в `pnpm-workspace.yaml` включены
`ignoreScripts`/`strictDepBuilds: false`, чтобы pnpm 11 не падал на
bigint-buffer/bufferutil). `NEXT_PUBLIC_*` вшиваются при сборке: после их
изменения нужен Redeploy. Живой проект: <https://solana-verdict.vercel.app>,
health — `/api/health`.
