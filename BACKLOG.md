# BACKLOG — Очередь автономного развития DirectUSDT

Приоритезированный список атомарных задач (по 1 задаче за ночной запуск 03:00).

- [x] 2026-12-24 Pivot День 1: полная пересборка в DirectUSDT (некастодиальный шлюз USDT TRC-20 + Cloudflare Workers/KV анти-реплей + Stripe-подобный UI + Python/JS SDK + 5 гайдов + автотесты).
- [ ] Добавить готовый шаблон Telegram-бота на `aiogram 3` (`examples/aiogram-vpn-bot/`) с кнопкой проверки оплаты и выдачей цифрового товара + страницу документации.
- [ ] Добавить готовый шаблон Telegram-бота на Node.js (`examples/telegraf-shop-bot/`) с приёмом HMAC-вебхука + гайд.
- [ ] Добавить встраиваемый Web Component `<direct-usdt-button>` (`assets/button.js`) для подключения кнопки оплаты на любой HTML/Shopify/Tilda сайт одной строкой.
- [ ] Добавить поддержку `returnUrl` авто-редиректа с обратным отсчётом 3с после подтверждения оплаты и кастомизацию цвета акцента на `/pay/`.
- [ ] Добавить в `worker/worker.mjs` эндпоинт `POST /v1/merchants/me/test-webhook` и кнопку «Send test webhook» в `/dashboard/`.
- [ ] Добавить PHP SDK (`sdk/php/DirectUSDT.php`) и руководство по интеграции в WooCommerce / WordPress без KYC.
- [ ] Добавить поддержку опциональной резервной проверки транзакций через публичный API Tronscan при недоступности TronGrid (HTTP 429/5xx).
- [ ] Добавить страницу сравнения комиссий и KYC (`DirectUSDT` vs `Cryptomus` vs `Wallet Pay` vs `NOWPayments`) для высококонверсионного поискового трафика.
- [ ] Добавить страницу калькулятора экономии на эквайринге (`0%` vs `1–3%` комиссий крипто-касс при обороте $1k–$100k/мес).
- [ ] Добавить страницу `/docs/usdt-trc20-micro-amount-matching/` с детальным разбором коллизий и алгоритма блокировок в Cloudflare KV.
- [ ] Добавить `examples/fastapi-webhook-receiver/` и обновить `sitemap.xml` / `README.md`.
