# OnChainTools — Live Crypto Funding Arbitrage, Grid Bot & USDT Fee Calculators

Live Web App: **[https://1lq1cnt.github.io/onchain-tools/](https://1lq1cnt.github.io/onchain-tools/)**

Fast, zero-tracking, client-side calculators and daily-updated market data for crypto futures, grid bot, and funding rate arbitrage traders:

- **Funding Rate Arbitrage Screener & Calculator** — daily cross-exchange funding spreads (Bybit, Binance, OKX, Bitget) with net APR and fee breakeven calculation.
- **Grid Bot Profit & Liquidation Calculator** — arithmetic & geometric grid spacing, net profit per grid after maker fees, and capital allocation.
- **USDT Network & Exchange Withdrawal Fee Comparator** — cheapest routes across TRC-20, Arbitrum, BSC (BEP-20), Polygon, Solana, and TON.
- **Pro Trader Toolkit** — client-side multi-exchange CSV trade PnL & fee normalizer (100% private in browser, zero server upload) + full arbitrage dataset export.

## Local Build & Verification (Zero Dependencies, Node.js >= 20)

```bash
node scripts/update-data.mjs
node scripts/build.mjs
node --test tests/project.test.mjs
```
