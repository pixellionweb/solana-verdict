# Сценарий демо-видео — Verdict

**Хронометраж:** 2:40, жёсткий лимит — 3:00.
**Голос за кадром:** английский. **Интерфейс сайта:** английский.
**Все пояснения в этом файле — на русском; по-английски только текст за кадром** (и названия кнопок/полей интерфейса, которые нельзя переводить).

**Живой сайт:** <https://solana-verdict.vercel.app>
**Репозиторий:** <https://github.com/pixellionweb/solana-verdict>

Видео должно доказать пять вещей:

1. Рынок pm-AMM может иметь **программный PDA** в качестве `authority`.
2. Разрешение — это **подписанная аттестация** над публичной спекой и сырыми байтами источника.
3. **Любой может пересчитать** разрешение (CLI печатает пять `PASS`).
4. Разрешение можно **оспорить** в окне; `finalize` тогда отклоняется.
5. Новые рынки можно **создавать и торговать** из UI с burner-кошельком.

---

## Перед записью — чеклист

- [ ] `curl https://solana-verdict.vercel.app/api/health` возвращает `"ok":true`,
      `"cluster":"devnet"`, `"rpcHost":"devnet.rpc.orbitflare.com"`,
      `"sponsorSecret":true`.
- [ ] На спонсорском кошельке `9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS`
      не меньше **3 SOL** (сейчас **8.33 SOL**). mUSDC на спонсоре: **320** —
      это три fallback-дрипа по 100 mUSDC; внешний pm-AMM-фаусет обычно даёт
      1000 mUSDC, если не упёрся в дневной лимит.
- [ ] Рынки уже в финальных состояниях: `D7RxaG…`, `HqSd4G…`, `E79Fky…` —
      `Finalized`; `C35S…` — `Disputed`. **Keeper для записи не обязателен**;
      запускайте его только если хотите показать live-аттестацию.
- [ ] Открыты вкладки (слева направо):
      1. <https://solana-verdict.vercel.app>
      2. <https://solana-verdict.vercel.app/market/HqSd4GGuwBnRKiKTjhewAgvWUsSt852G4XNXzKmLXXg6>
      3. <https://solana-verdict.vercel.app/market/C35SH5Shrj6ddA7u4M1ANNVogfNjb52ffqLd3xuf3w6k>
      4. <https://github.com/pixellionweb/solana-verdict/blob/main/VERIFY.md>
         (репозиторий уже public)
      5. <https://solscan.io/tx/2r3pKAv3FwyvwTRvHWTixAcbDqcV6apY6oeQUQq6M5jXyT7CQevvcLBMfpdzdTePFmx6cjvWHQhVqVU72dvpsxX?cluster=devnet>
      6. <https://solscan.io/tx/362hNaQLjzq3QdZpwyhKqx9M3fopeUPLZGD3D2zZw7joE37Qfi3DS5FejavkgwPpwyWhvduVbSRwbzVVU6eZBKPM?cluster=devnet>
      7. <https://solscan.io/tx/44C2d2cR3V4b6Eq7vAxmYwaVv1ZoaXzrWiG1t4MWf8ti7vtBguZKH5mrTWDuWW2TnGEucoEiofbizs9EpDCZCB7s?cluster=devnet>
      8. терминал в корне репозитория, шрифт 16–18 pt.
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
      incognito-окно. Спонсор выдаёт 0.15 SOL; кнопка **Fund** в шапке —
      1000 mUSDC (внешний фаусет) либо 100 mUSDC из `/api/faucet`, если
      внешний фаусет упёрся в дневной лимит.
- [ ] Запись: 1080p, 30 fps, микрофон проверен, уведомления выключены
      (Focus / Do Not Disturb), курсор крупный.
- [ ] Прогнать создание рынка **до записи** (dry run), чтобы знать тайминги:
      кнопка **Create market** и депозит ликвидности занимают ~10–20 с.
- [ ] До дедлайна сабмита ~24 часа (8 декабря, 22:00 CET / 21:00 UTC) —
      записывайте сегодня.

> Не показывать в кадре: `.env.local`, Vercel dashboard, ключи OrbitFlare/Pyth,
> `id.json`, чужие вкладки. В кадре только devnet-адреса и публичные ссылки.

---

## Тайминг

### 0:00–0:12 — Вступление

**Экран:** главная страница, без прокрутки, курсор неподвижен.
**Действия:** нет.
**Текст за кадром (EN):**
> Prediction markets are only as good as their resolution. On pm-AMM, one key
> decides who gets paid. Verdict replaces that key with a program.

### 0:12–0:32 — Живые рынки

**Экран:** медленно прокрутите список рынков, наведите курсор на карточки.
**Действия:** нет.
**Текст за кадром (EN):**
> These are live pm-AMM markets on Solana devnet. Every resolution is a signed
> attestation over a public spec and the raw upstream evidence. Three are
> finalized, one is disputed — and all of them can be recomputed.

### 0:32–1:02 — Разрешённый рынок

**Экран:** откройте вкладку `HqSd4G…` (или кликните его карточку). Покажите
карточки `Resolution` и `Spec`.
**Действия:**
- `Resolution` — исход **NO**, reading **0.004397**, хэш evidence, окно спора.
- `Spec` — источник `funding · fapi.binance.com`, правило `gte 0.01`, spec hash
  `98e8af…`.
- По желанию кликните по хэшу evidence, чтобы на две секунды показать сырой JSON.
**Текст за кадром (EN):**
> This market asked whether SOL-PERP funding was at least zero point zero one
> percent. The keeper read Binance, signed the reading, and posted the hash of
> the raw response on-chain. The challenge window closed with no dispute, and
> finalize resolved the market through pm-AMM. The result was NO.

### 1:02–1:32 — Проверка

**Экран:** переключитесь в терминал. Выполните команду. Задержитесь на выводе.
**Действия:** нажмите Enter.
**Ожидаемый вывод:**
```
PASS  specHash
PASS  evidenceHash
PASS  reading
PASS  outcome
PASS  signature
OK
```
**Текст за кадром (EN):**
> Anyone can verify it with one command. It re-derives the spec hash, the
> evidence hash, the reading, the outcome, and the resolver's signature. Five
> independent checks — all pass. If any one of them failed, the resolution would
> be invalid.

### 1:32–1:55 — Спор

**Экран:** переключитесь на вкладку `C35S…`. Покажите `Disputed — arbitration
pending`; при желании — dispute-транзакцию в заранее открытой вкладке Solscan.
**Действия:** прокрутите к карточке `Resolution`; наведите курсор на ссылку
dispute-транзакции.
**Текст за кадром (EN):**
> If the resolver is wrong, anyone can dispute inside the window by posting a
> bond. The program freezes the market: finalize is rejected, and the dispute
> goes to arbitration. This market is disputed right now.

### 1:55–2:28 — Создание и сделка

**Экран:** откройте <https://solana-verdict.vercel.app/create>.
**Действия:**
1. Выберите шаблон **Funding rate**.
2. Оставьте предзаполненный вопрос (или поменяйте порог/дату на ближайшую).
3. Оставьте короткое окно спора (60–600 с) для демо.
4. Нажмите **Create market**; дождитесь транзакции и страницы нового рынка.
5. В панели **Trade** купите небольшую позицию **YES** (например, 5 mUSDC).
6. Покажите позицию/пулы и подтверждённую транзакцию.

**Текст за кадром (EN):**
> Creating a market starts with a template. Funding rate already encodes the
> spec: the source, the JSON path, the threshold and the resolve time. We keep
> the prefilled question — you could change the threshold or the deadline — and
> a short dispute window for the demo. Create market initializes the pm-AMM
> market with Verdict's PDA as authority and deposits the first liquidity, so
> trading starts immediately. The funded burner — no extension — buys five
> mUSDC of YES; the transaction confirms, the new market page opens, and the
> pools update.

### 2:28–2:45 — Финал

**Экран:** вернитесь на главную (или на разрешённый рынок). В пост-продакшене
добавьте конечную заставку с двумя URL.
**Действия:** нет.
**Текст за кадром (EN):**
> Verdict is live on devnet: the program, the keeper, the UI, and a public
> verification guide. The repo is open. This is the resolution layer pm-AMM
> needs.

**Конечная заставка:**
```
solana-verdict.vercel.app
github.com/pixellionweb/solana-verdict
```

---

## Если что-то сломалось

| Проблема | Что делать |
|---|---|
| Главная медленная / карточка рынка не видна | Откройте прямые URL рынков из вкладок — они не зависят от списка. |
| У burner'а нет SOL | Перезагрузите страницу: спонсор выдаёт 0.15 SOL. Проверьте `/api/health`; если `sponsorSecret:false` — env на Vercel сломан, не записывайте. |
| У burner'а есть SOL, но нет mUSDC | Нажмите **Fund** в шапке. Внешний pm-AMM-фаусет может быть на дневном лимите; приложение уйдёт на `/api/faucet` и пришлёт 100 mUSDC со спонсора. |
| Создание рынка не проходит | Пропустите сегмент создания; используйте финализированный `HqSd4G…` (или `E79Fky…`) как «живое состояние» и закончите на 2:10. Главное доказательство — разрешённый рынок + проверка. |
| Команда проверки падает | Остановитесь. Не подделывайте результат; проверьте пути к спеке/evidence (прогоните команду до записи). |
| На странице `Disputed` нет ссылки на транзакцию | Покажите заранее открытую вкладку Solscan с dispute-транзакцией. |

**Жёсткое правило:** если видео выходит за 3:00 — режьте сегмент создания, а не
сегмент проверки.

## После записи

1. Обрежьте паузы; вывод проверки должен оставаться читаемым не меньше 4 секунд.
2. Субтитры — по желанию (авто-субтитры YouTube достаточно).
3. Загрузите **unlisted** на YouTube (или Loom); название — на ваш выбор.
4. Вставьте URL в `README.md` и `docs/submission.md`.
5. Сохраните исходную запись: судьи могут попросить её.
