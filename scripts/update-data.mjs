import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'data', 'market-snapshot.json');

const TARGET_SYMBOLS = [
  'BTC', 'ETH', 'SOL', 'TON', 'XRP', 'DOGE', 'BNB', 'ADA', 'AVAX', 'LINK',
  'DOT', 'NEAR', 'APT', 'ARB', 'OP', 'SUI', 'PEPE', 'WIF', 'LTC', 'TRX',
  'ATOM', 'INJ', 'TIA', 'RENDER', 'AAVE'
];

const FALLBACK_PRICES = {
  BTC: 96500, ETH: 3450, SOL: 195, TON: 5.6, XRP: 2.25, DOGE: 0.33, BNB: 690,
  ADA: 0.92, AVAX: 38, LINK: 23, DOT: 7.4, NEAR: 5.5, APT: 9.8, ARB: 0.82,
  OP: 1.85, SUI: 4.3, PEPE: 0.000019, WIF: 2.05, LTC: 106, TRX: 0.25,
  ATOM: 7.1, INJ: 22.5, TIA: 5.4, RENDER: 7.6, AAVE: 325
};

const USDT_ROUTES = [
  { slug: 'trc20', network: 'TRON (TRC-20)', avgChainGasUsd: 2.1, confirmSec: 3, binanceFee: 1.0, bybitFee: 1.0, okxFee: 1.0, bitgetFee: 1.0 },
  { slug: 'arbitrum', network: 'Arbitrum One', avgChainGasUsd: 0.02, confirmSec: 2, binanceFee: 0.16, bybitFee: 0.3, okxFee: 0.15, bitgetFee: 0.1 },
  { slug: 'bsc-bep20', network: 'BNB Smart Chain (BEP-20)', avgChainGasUsd: 0.03, confirmSec: 3, binanceFee: 0.0, bybitFee: 0.3, okxFee: 0.3, bitgetFee: 0.0 },
  { slug: 'ton', network: 'TON (Jetton USDT)', avgChainGasUsd: 0.04, confirmSec: 5, binanceFee: 0.2, bybitFee: 0.0, okxFee: 0.15, bitgetFee: 0.0 },
  { slug: 'solana', network: 'Solana (SPL USDT)', avgChainGasUsd: 0.005, confirmSec: 1, binanceFee: 0.5, bybitFee: 0.5, okxFee: 0.4, bitgetFee: 0.3 },
  { slug: 'polygon', network: 'Polygon PoS', avgChainGasUsd: 0.01, confirmSec: 4, binanceFee: 0.15, bybitFee: 0.2, okxFee: 0.2, bitgetFee: 0.1 }
];

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'OnChainTools/1.0' },
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
}

async function fetchBybit() {
  const data = await fetchJson('https://api.bybit.com/v5/market/tickers?category=linear');
  const map = {};
  for (const item of data?.result?.list || []) {
    if (!String(item.symbol).endsWith('USDT')) continue;
    let base = item.symbol.slice(0, -4);
    let price = parseFloat(item.markPrice || item.lastPrice) || 0;
    if (base.startsWith('1000') && TARGET_SYMBOLS.includes(base.slice(4))) {
      base = base.slice(4);
      price = price / 1000;
    }
    if (!TARGET_SYMBOLS.includes(base)) continue;
    const ratePct = (parseFloat(item.fundingRate) || 0) * 100;
    const high24 = parseFloat(item.highPrice24h) || price * 1.04;
    const low24 = parseFloat(item.lowPrice24h) || price * 0.96;
    map[base] = { price, rate8hPct: Number(ratePct.toFixed(4)), high24, low24 };
  }
  return map;
}

async function fetchBinance() {
  const list = await fetchJson('https://fapi.binance.com/fapi/v1/premiumIndex');
  const map = {};
  for (const item of Array.isArray(list) ? list : []) {
    if (!String(item.symbol).endsWith('USDT')) continue;
    let base = item.symbol.slice(0, -4);
    let price = parseFloat(item.markPrice) || 0;
    if (base.startsWith('1000') && TARGET_SYMBOLS.includes(base.slice(4))) {
      base = base.slice(4);
      price = price / 1000;
    }
    if (!TARGET_SYMBOLS.includes(base)) continue;
    const ratePct = (parseFloat(item.lastFundingRate) || 0) * 100;
    map[base] = { price, rate8hPct: Number(ratePct.toFixed(4)) };
  }
  return map;
}

async function fetchBitget() {
  const data = await fetchJson('https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES');
  const map = {};
  for (const item of data?.data || []) {
    if (!String(item.symbol).endsWith('USDT')) continue;
    let base = item.symbol.slice(0, -4);
    let price = parseFloat(item.markPrice || item.lastPr) || 0;
    if (base.startsWith('1000') && TARGET_SYMBOLS.includes(base.slice(4))) {
      base = base.slice(4);
      price = price / 1000;
    }
    if (!TARGET_SYMBOLS.includes(base)) continue;
    const ratePct = (parseFloat(item.fundingRate) || 0) * 100;
    map[base] = { price, rate8hPct: Number(ratePct.toFixed(4)) };
  }
  return map;
}

async function fetchGate() {
  const list = await fetchJson('https://api.gateio.ws/api/v4/futures/usdt/contracts');
  const map = {};
  for (const item of Array.isArray(list) ? list : []) {
    if (!String(item.name).endsWith('_USDT')) continue;
    const base = item.name.slice(0, -5);
    if (!TARGET_SYMBOLS.includes(base)) continue;
    const price = parseFloat(item.mark_price || item.last_price) || 0;
    const ratePct = (parseFloat(item.funding_rate) || 0) * 100;
    map[base] = { price, rate8hPct: Number(ratePct.toFixed(4)) };
  }
  return map;
}

const [bybitRes, binanceRes, bitgetRes, gateRes] = await Promise.allSettled([
  fetchBybit(),
  fetchBinance(),
  fetchBitget(),
  fetchGate()
]);

const sources = {
  Bybit: bybitRes.status === 'fulfilled' ? bybitRes.value : {},
  Binance: binanceRes.status === 'fulfilled' ? binanceRes.value : {},
  Bitget: bitgetRes.status === 'fulfilled' ? bitgetRes.value : {},
  Gate: gateRes.status === 'fulfilled' ? gateRes.value : {}
};

const activeExchanges = Object.entries(sources)
  .filter(([, m]) => Object.keys(m).length > 0)
  .map(([k]) => k);

let prevAssets = {};
if (fs.existsSync(DATA_PATH)) {
  try {
    const prev = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
    for (const a of prev.assets || []) prevAssets[a.symbol] = a;
  } catch {}
}

const assets = TARGET_SYMBOLS.map((symbol) => {
  const rates = {};
  let price = 0;
  let high24 = 0;
  let low24 = 0;

  for (const [exName, exMap] of Object.entries(sources)) {
    if (exMap[symbol]) {
      rates[exName] = exMap[symbol].rate8hPct;
      if (!price && exMap[symbol].price > 0) price = exMap[symbol].price;
      if (exMap[symbol].high24) high24 = exMap[symbol].high24;
      if (exMap[symbol].low24) low24 = exMap[symbol].low24;
    }
  }

  if (!price) price = prevAssets[symbol]?.price || FALLBACK_PRICES[symbol] || 10;
  if (Object.keys(rates).length === 0) {
    Object.assign(rates, prevAssets[symbol]?.rates || { Bybit: 0.01, Binance: 0.01, Bitget: 0.008, Gate: 0.012 });
  }

  const entries = Object.entries(rates).sort((a, b) => b[1] - a[1]);
  const [bestShortEx, bestShortRate] = entries[0];
  const [bestLongEx, bestLongRate] = entries[entries.length - 1];
  // Compare perp-perp spread vs spot-perp (0% funding on spot)
  const perpSpread8h = Number((bestShortRate - bestLongRate).toFixed(4));
  const spotSpread8h = Number(Math.max(0, bestShortRate).toFixed(4));
  const bestSpread8h = Math.max(perpSpread8h, spotSpread8h);
  const strategy = perpSpread8h >= spotSpread8h && entries.length > 1
    ? `Short ${bestShortEx} / Long ${bestLongEx}`
    : `Short ${bestShortEx} / Buy Spot`;

  const rangeLow = low24 > 0 ? Number((low24 * 0.96).toPrecision(5)) : Number((price * 0.88).toPrecision(5));
  const rangeHigh = high24 > 0 ? Number((high24 * 1.04).toPrecision(5)) : Number((price * 1.12).toPrecision(5));

  return {
    symbol,
    pair: `${symbol}USDT`,
    slug: symbol.toLowerCase(),
    price: Number(price.toPrecision(6)),
    rates,
    bestShortEx,
    bestShortRate,
    bestLongEx,
    bestLongRate,
    bestSpread8h,
    estAprPct: Number((bestSpread8h * 3 * 365).toFixed(2)),
    strategy,
    suggestedGridLow: rangeLow,
    suggestedGridHigh: rangeHigh
  };
});

assets.sort((a, b) => b.estAprPct - a.estAprPct);

const snapshot = {
  updatedAt: new Date().toISOString(),
  activeExchanges,
  assetsCount: assets.length,
  assets,
  usdtRoutes: USDT_ROUTES
};

fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
fs.writeFileSync(DATA_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');

const statePath = path.join(ROOT, 'STATE.json');
if (fs.existsSync(statePath)) {
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  state.lastMarketUpdateAt = snapshot.updatedAt;
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

console.log(`[update-data] Saved ${assets.length} assets from [${activeExchanges.join(', ')}]. Top APR: ${assets[0]?.symbol} (${assets[0]?.estAprPct}%)`);
