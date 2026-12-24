# DAILY RUNBOOK — DirectUSDT (Autonomous 03:00 Europe/Kyiv Protocol)

Этот регламент выполняется агентом автоматически каждую ночь при запуске по расписанию в рабочей папке `C:\Users\Oleg\.gemini\antigravity\scratch\onchain-tools`.

## Незыблемые правила
1. **0 внешних npm-зависимостей** (`node_modules` не создаётся; на Windows отключён `npm.ps1`).
2. **Реквизиты неприкосновенны:** `platformWallet` (`TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wu`) и `usdtContract` (`TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`) в `config.json` менять запрещено.
3. **Серверная безопасность:** `worker/worker.mjs` использует только WebCrypto и KV (`PAY_KV`), без Node.js-специфичных импортов. Никогда не коммитить `.env` или `CLOUDFLARE_API_TOKEN`.
4. **Чистый швейцарско-финтехный дизайн:** `#FAFAFA`, `#FFFFFF`, `#111111`, `#E5E5E5` `1px` границы, `6px` радиус — без неоновых карточек, градиентов и рекламной воды.
5. **Пуш строго при зелёных тестах:** `git push origin main` разрешён только после `node --test tests/project.test.mjs` (`exit 0`).

## Шаги каждого ночного запуска
1. Прочитать `STATE.json`, `BACKLOG.md` и последние записи `JOURNAL.md`. Выполнить `git pull --rebase origin main`.
2. Проверить реальные входящие поступления `USDT TRC-20` на адрес владельца: `node scripts/check-revenue.mjs`.
3. Взять **ровно 1** верхнюю незавершённую задачу (`- [ ]`) из `BACKLOG.md`, реализовать её минимально и чисто с тестами в `tests/project.test.mjs`. Отметить `- [x] YYYY-MM-DD`.
4. Выполнить `node scripts/build.mjs` и `node --test tests/project.test.mjs`.
   - Если `CLOUDFLARE_API_TOKEN` доступен и менялся `worker/worker.mjs` — выполнить `node scripts/deploy-worker.mjs`.
   - Если тесты упали — откатить проблемный дифф и не пушить сломанный код.
5. Обновить `STATE.json` (`dayCount + 1`, `lastRunAt`, `lastRunStatus`, `pagesGenerated`), дописать отчёт в `JOURNAL.md`.
6. Выполнить `git add -A`, `git commit -m "chore(daily): day <N> <short-task>"`, `git push origin main` (`GCM_INTERACTIVE=never`) и `node scripts/ping-indexnow.mjs`.
