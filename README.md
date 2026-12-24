# DirectUSDT — Non-Custodial USDT TRC-20 Checkout & Webhook API

Live site: **[https://1lq1cnt.github.io/onchain-tools/](https://1lq1cnt.github.io/onchain-tools/)**

Accept **USDT (TRC-20)** payments directly into your own TRON wallet (`Trust Wallet`, `TronLink`, hardware wallet) with zero KYC, zero escrow, and zero percentage fees.

## Highlights
- **Non-custodial settlement:** Buyers send USDT directly to your `T...` address.
- **Server-side anti-replay verification (Cloudflare Workers + KV):** 30-minute unique 4-decimal micro-amount locks, `block_timestamp >= createdAt - 15s` enforcement, and permanent `used_tx:<txId>` burning.
- **HMAC-SHA256 webhooks & direct Telegram alerts:** Plug in your HTTPS endpoint or a Telegram Bot `sendMessage` URL.
- **Zero-dependency SDKs:** `sdk/python/directusdt.py` and `sdk/js/directusdt.mjs`.

## Pricing
- **Free:** 10 confirmed invoices included.
- **Starter 300:** $12 USDT (300 credits, never expire).
- **Growth 1500:** $39 USDT (1,500 credits, never expire, white-label checkout).

## Local Commands (Node.js >= 20, 0 npm dependencies)
```bash
node scripts/build.mjs
node --test tests/project.test.mjs
CLOUDFLARE_API_TOKEN=... node scripts/deploy-worker.mjs
```
