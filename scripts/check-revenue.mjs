import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeTronAddress } from '../src/tron.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const statePath = path.join(ROOT, 'STATE.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));

const { platformWallet, usdtContract, decimals } = config.payment;
await decodeTronAddress(platformWallet);
await decodeTronAddress(usdtContract);

async function checkRevenue() {
  const url = `https://api.trongrid.io/v1/accounts/${platformWallet}/transactions/trc20?only_confirmed=true&contract_address=${usdtContract}&limit=100`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      console.warn(`[check-revenue] TronGrid HTTP ${res.status} — keeping previous revenue state.`);
      return;
    }
    const payload = await res.json();
    const txs = Array.isArray(payload?.data) ? payload.data : [];
    const divisor = 10 ** (decimals || 6);
    const known = new Set(state.verifiedTxIds || []);

    let totalUsdt = Number(state.revenueUsdtTotal) || 0;
    let salesCount = Number(state.salesCount) || 0;
    let newFound = 0;

    for (const tx of txs) {
      const txId = tx.transaction_id;
      if (!txId || known.has(txId)) continue;
      if (tx.to !== platformWallet) continue;
      if (tx.token_info?.address && tx.token_info.address !== usdtContract) continue;

      const amount = Number(tx.value || 0) / divisor;
      if (!(amount > 0)) continue;

      known.add(txId);
      totalUsdt = Number((totalUsdt + amount).toFixed(6));
      if (amount >= config.plans.starter.priceUsdt) {
        salesCount += 1;
      }
      newFound += 1;
    }

    state.verifiedTxIds = Array.from(known);
    state.revenueUsdtTotal = totalUsdt;
    state.salesCount = salesCount;
    state.lastRevenueCheckAt = new Date().toISOString();
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
    console.log(`[check-revenue] OK | new_tx=${newFound} | sales=${salesCount} | total_usdt=${totalUsdt}`);
  } catch (err) {
    console.warn(`[check-revenue] Network warning: ${err.message}`);
  }
}

await checkRevenue();
