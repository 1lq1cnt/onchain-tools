import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeTronAddress } from '../src/tron.mjs';
import { calcFundingArbitrage, calcGridBot } from '../src/calculators.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const snapshot = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'market-snapshot.json'), 'utf8'));

const ownerAddr = decodeTronAddress(config.payment.tronAddress);
const usdtAddr = decodeTronAddress(config.payment.usdtContract);
const siteUrl = config.siteUrl.replace(/\/$/, '');
const basePath = new URL(siteUrl).pathname.replace(/\/$/, ''); // "/onchain-tools"

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function writeDoc(relPath, content) {
  const full = path.join(DOCS, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function renderProSection() {
  return `
  <section id="pro" class="card card-pro" style="margin-top:24px;">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      <h2 style="margin:0;">Pro Trader Toolkit <span class="badge badge-pro">$${config.proPriceUsd} Lifetime · No KYC</span></h2>
      <button type="button" id="btn-sample-csv" class="btn btn-outline">Preview Sample PnL Report</button>
    </div>
    <p style="color:var(--muted);margin-top:0;">
      100% client-side Multi-Exchange CSV Trade PnL &amp; Fee Normalizer (Binance, Bybit, OKX — your trade files never leave your browser) + full 25-pair Funding Arbitrage &amp; Volatility Grid CSV exporter.
    </p>
    <div id="sample-preview-out" class="alert mono" style="display:none;"></div>

    <div id="pro-checkout-box">
      <div class="grid-2" style="margin-bottom:0;">
        <div>
          <h3 style="font-size:1rem;margin-bottom:8px;">Step 1 — Send Exact USDT (TRC-20)</h3>
          <label for="pay-address">Recipient Address — ${esc(config.payment.network)}</label>
          <div class="copy-row">
            <input id="pay-address" type="text" readonly value="${esc(config.payment.tronAddress)}">
            <button type="button" class="btn btn-outline" data-copy-target="pay-address">Copy</button>
          </div>
          <label for="pay-exact-amount">Your Unique Exact Amount (USDT TRC-20)</label>
          <div class="copy-row">
            <input id="pay-exact-amount" type="text" readonly value="${config.proPriceUsd}.0000">
            <button type="button" class="btn btn-pro" data-copy-target="pay-exact-amount">Copy Amount</button>
          </div>
          <div class="alert" style="font-size:0.8rem;color:var(--muted);">
            Send <strong>USDT on TRON (TRC-20)</strong> only. The 4-digit decimal tag binds your payment cryptographically in your browser without requiring a Memo field or account signup.
          </div>
        </div>
        <div>
          <h3 style="font-size:1rem;margin-bottom:8px;">Step 2 — Instant On-Chain Unlock</h3>
          <label for="pay-tx-input">Paste TRON Transaction Hash (txID) or Backup Key</label>
          <input id="pay-tx-input" type="text" placeholder="64-char TRON txID or trc20:txID:secret" style="margin-bottom:10px;">
          <button type="button" id="btn-verify-tx" class="btn btn-pro" style="width:100%;">Verify On-Chain &amp; Unlock Pro</button>
          <div id="pay-status" style="margin-top:10px;"></div>
        </div>
      </div>
    </div>

    <div id="pro-unlocked-box" style="display:none;">
      <div class="alert pos" style="border-color:var(--accent);">
        <strong>Pro Unlocked!</strong> Save your lifetime backup key to restore Pro on any browser or device.
      </div>
      <div class="copy-row">
        <input id="pro-license-display" type="text" readonly value="">
        <button type="button" class="btn btn-outline" data-copy-target="pro-license-display">Copy Key</button>
        <button type="button" id="btn-download-key" class="btn btn-outline">Download .txt</button>
      </div>
      <div class="grid-2">
        <div class="stat-box">
          <h3 style="font-size:0.98rem;margin-bottom:8px;">Multi-Exchange CSV PnL Normalizer</h3>
          <input type="file" id="pro-csv-file" accept=".csv,.txt" style="margin-bottom:10px;">
          <div id="pro-csv-summary" class="mono" style="font-size:0.85rem;margin-bottom:10px;color:var(--muted);">Select a Binance, Bybit, or OKX trade history CSV.</div>
          <button type="button" id="btn-dl-normalized" class="btn" style="display:none;">Download Clean Excel CSV</button>
        </div>
        <div class="stat-box">
          <h3 style="font-size:0.98rem;margin-bottom:8px;">Full Arbitrage &amp; Grid Dataset</h3>
          <p style="font-size:0.84rem;color:var(--muted);margin-top:0;">Export all ${snapshot.assets.length} tracked futures pairs with cross-exchange spreads and suggested 24h grid bounds.</p>
          <button type="button" id="btn-dl-screener" class="btn btn-pro">Export Screener CSV</button>
        </div>
      </div>
    </div>
  </section>`;
}

function renderLayout({ title, description, canonicalPath, jsonLd, bodyHtml }) {
  const clientCfg = {
    basePath,
    proPriceUsd: config.proPriceUsd,
    tronAddress: ownerAddr.base58,
    tronAddressHex20: ownerAddr.hex20,
    usdtContractHex20: usdtAddr.hex20,
    pbkdf2Salt: config.payment.pbkdf2Salt,
    pbkdf2Iterations: config.payment.pbkdf2Iterations
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${siteUrl}${canonicalPath}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${siteUrl}${canonicalPath}">
  <meta property="og:type" content="website">
  <link rel="stylesheet" href="${basePath}/assets/styles.css">
  ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ''}
</head>
<body>
  <header class="topbar">
    <div class="container topbar-inner">
      <a class="brand" href="${basePath}/">
        <span>OnChainTools</span>
        <span class="badge">LIVE DATA</span>
      </a>
      <nav class="nav-links">
        <a href="${basePath}/#funding">Funding Arbitrage</a>
        <a href="${basePath}/#grid">Grid Calculator</a>
        <a href="${basePath}/#fees">USDT Fees</a>
        <a href="${basePath}/#pro" class="badge badge-pro">Pro Toolkit ($${config.proPriceUsd})</a>
      </nav>
    </div>
  </header>
  <main class="container">
    ${bodyHtml}
    ${renderProSection()}
  </main>
  <footer class="container footer">
    <div>Updated daily at 03:00 UTC+2 from public exchange market feeds (${esc(snapshot.activeExchanges.join(', '))}). Last snapshot: <span class="mono">${esc(snapshot.updatedAt)}</span>.</div>
    <div style="margin-top:6px;">Client-side calculators for informational &amp; educational purposes only; not financial advice. <a href="${esc(config.repoUrl)}">GitHub Repository</a> · <a href="${basePath}/sitemap.xml">Sitemap</a></div>
  </footer>
  <script>window.OCT_CONFIG=${JSON.stringify(clientCfg)};</script>
  <script src="${basePath}/assets/app.js"></script>
</body>
</html>`;
}

// Clean & prepare docs
fs.rmSync(DOCS, { recursive: true, force: true });
fs.mkdirSync(path.join(DOCS, 'assets'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'data'), { recursive: true });

fs.copyFileSync(path.join(ROOT, 'src', 'client', 'styles.css'), path.join(DOCS, 'assets', 'styles.css'));
fs.copyFileSync(path.join(ROOT, 'src', 'client', 'app.js'), path.join(DOCS, 'assets', 'app.js'));
fs.copyFileSync(path.join(ROOT, 'data', 'market-snapshot.json'), path.join(DOCS, 'data', 'market-snapshot.json'));
writeDoc('.nojekyll', '');
writeDoc(`${config.indexNowKey}.txt`, config.indexNowKey);
writeDoc('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);

const sitemapPaths = ['/'];
const topAsset = snapshot.assets[0];
const btcAsset = snapshot.assets.find((a) => a.symbol === 'BTC') || topAsset;

// 1. Home Page
const homeBody = `
  <section class="hero">
    <h1>Crypto Funding Rate Arbitrage, Grid Bot &amp; USDT Fee Calculators</h1>
    <p>Zero-signup, live-data calculators updated daily across ${esc(snapshot.activeExchanges.join(', '))}. Spot delta-neutral funding spreads, verify net grid bot profitability after fees, and find the cheapest USDT transfer route.</p>
  </section>

  <section id="funding" class="card">
    <h2>Live Funding Rate Arbitrage Screener (Top Spreads Today)</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Pair</th>
            <th>Mark Price</th>
            <th>Best Strategy</th>
            <th>8h Net Spread</th>
            <th>Est. APR</th>
            <th>Calculators</th>
          </tr>
        </thead>
        <tbody>
          ${snapshot.assets.slice(0, 12).map((a) => `
          <tr>
            <td><strong><a href="${basePath}/funding-arbitrage/${a.slug}/">${esc(a.pair)}</a></strong></td>
            <td class="mono">$${a.price}</td>
            <td>${esc(a.strategy)}</td>
            <td class="mono pos">+${a.bestSpread8h.toFixed(4)}%</td>
            <td class="mono pos"><strong>${a.estAprPct.toFixed(2)}%</strong></td>
            <td>
              <a href="${basePath}/funding-arbitrage/${a.slug}/">Funding</a> ·
              <a href="${basePath}/grid-calculator/${a.slug}/">Grid</a>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>

  <div class="grid-2">
    <section class="card">
      <h2>Funding Arbitrage Profit Calculator</h2>
      <div class="form-grid">
        <div><label for="fa-cap">Capital (USDT)</label><input id="fa-cap" type="number" value="2500" step="100"></div>
        <div><label for="fa-short">Short 8h Rate (%)</label><input id="fa-short" type="number" value="${topAsset.bestShortRate}" step="0.001"></div>
        <div><label for="fa-long">Long 8h Rate (%)</label><input id="fa-long" type="number" value="${Math.min(0, topAsset.bestLongRate)}" step="0.001"></div>
        <div><label for="fa-fee">Roundtrip Fees (%)</label><input id="fa-fee" type="number" value="0.16" step="0.01"></div>
      </div>
      <div class="stats-grid">
        <div class="stat-box"><div class="stat-label">Net 8h Spread</div><div id="fa-out-spread" class="stat-val">+0.00%</div></div>
        <div class="stat-box"><div class="stat-label">Est. APR</div><div id="fa-out-apr" class="stat-val pos">0.00%</div></div>
        <div class="stat-box"><div class="stat-label">Daily Payout</div><div id="fa-out-daily" class="stat-val">$0.00</div></div>
        <div class="stat-box"><div class="stat-label">30-Day Payout</div><div id="fa-out-monthly" class="stat-val">$0.00</div></div>
        <div class="stat-box"><div class="stat-label">Fee Breakeven</div><div id="fa-out-breakeven" class="stat-val">0h</div></div>
      </div>
    </section>

    <section id="grid" class="card">
      <h2>Grid Bot Profit &amp; Liquidation Calculator (${esc(btcAsset.symbol)})</h2>
      <div class="form-grid">
        <div><label for="gb-low">Lower Price ($)</label><input id="gb-low" type="number" value="${btcAsset.suggestedGridLow}" step="any"></div>
        <div><label for="gb-high">Upper Price ($)</label><input id="gb-high" type="number" value="${btcAsset.suggestedGridHigh}" step="any"></div>
        <div><label for="gb-grids">Grid Count</label><input id="gb-grids" type="number" value="25" min="2" max="500"></div>
        <div><label for="gb-inv">Margin (USDT)</label><input id="gb-inv" type="number" value="1000" step="50"></div>
        <div><label for="gb-fee">Maker Fee (%)</label><input id="gb-fee" type="number" value="0.02" step="0.005"></div>
        <div><label for="gb-lev">Leverage (x)</label><input id="gb-lev" type="number" value="1" min="1" max="50"></div>
      </div>
      <div class="stats-grid">
        <div class="stat-box"><div class="stat-label">Grid Step ($)</div><div id="gb-out-step" class="stat-val">$0</div></div>
        <div class="stat-box"><div class="stat-label">Net / Grid (%)</div><div id="gb-out-netpct" class="stat-val pos">0%</div></div>
        <div class="stat-box"><div class="stat-label">Profit / Fill</div><div id="gb-out-profit" class="stat-val">$0</div></div>
        <div class="stat-box"><div class="stat-label">Est. Liq Price</div><div id="gb-out-liq" class="stat-val">Spot</div></div>
      </div>
    </section>
  </div>

  <section id="fees" class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
      <h2 style="margin:0;">USDT Withdrawal &amp; Network Gas Fee Comparator</h2>
      <div style="width:220px;">
        <label for="uf-amount">Transfer Amount (USDT)</label>
        <input id="uf-amount" type="number" value="500" step="50">
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Network</th>
            <th>Binance Fee</th>
            <th>Bybit Fee</th>
            <th>OKX Fee</th>
            <th>On-Chain Gas</th>
            <th>Net Received (Binance)</th>
            <th>Fee %</th>
          </tr>
        </thead>
        <tbody>
          ${snapshot.usdtRoutes.map((r) => `
          <tr data-fee-usd="${r.binanceFee}">
            <td><strong><a href="${basePath}/usdt-fees/${r.slug}/">${esc(r.network)}</a></strong></td>
            <td class="mono">$${r.binanceFee.toFixed(2)}</td>
            <td class="mono">$${r.bybitFee.toFixed(2)}</td>
            <td class="mono">$${r.okxFee.toFixed(2)}</td>
            <td class="mono">~$${r.avgChainGasUsd}</td>
            <td class="mono pos uf-net">$0.00</td>
            <td class="mono uf-pct">0.00%</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
  </section>

  <section class="card" style="margin-top:18px;">
    <h3>All Pair Calculators</h3>
    <div class="pill-list">
      ${snapshot.assets.map((a) => `<a class="pill" href="${basePath}/funding-arbitrage/${a.slug}/">${esc(a.symbol)} Funding (${a.estAprPct}%)</a>`).join('')}
      ${snapshot.assets.map((a) => `<a class="pill" href="${basePath}/grid-calculator/${a.slug}/">${esc(a.symbol)} Grid Bot</a>`).join('')}
    </div>
  </section>
`;

writeDoc('index.html', renderLayout({
  title: 'OnChainTools — Crypto Funding Rate Arbitrage, Grid Bot & USDT Fee Calculators',
  description: 'Free daily-updated crypto funding rate arbitrage screener, futures grid bot profit & liquidation calculator, and USDT TRC-20/Arbitrum/TON withdrawal fee comparator.',
  canonicalPath: '/',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'OnChainTools Crypto Trader Calculators',
    url: `${siteUrl}/`,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'All'
  },
  bodyHtml: homeBody
}));

// 2. Programmatic SEO: Funding Arbitrage Pages (25 assets)
for (const asset of snapshot.assets) {
  const relUrl = `/funding-arbitrage/${asset.slug}/`;
  sitemapPaths.push(relUrl);
  const longRateForCalc = asset.strategy.includes('Buy Spot') ? 0 : asset.bestLongRate;
  const sampleCalc = calcFundingArbitrage({
    capitalUsd: 2000,
    rateShort8hPct: asset.bestShortRate,
    rateLong8hPct: longRateForCalc,
    entryExitFeePct: 0.16
  });

  const body = `
  <section class="hero">
    <div class="badge" style="display:inline-block;margin-bottom:8px;">${esc(asset.pair)} · FUNDING ARBITRAGE</div>
    <h1>${esc(asset.symbol)} Funding Rate Arbitrage Calculator &amp; Live Exchange Spreads</h1>
    <p>Current ${esc(asset.pair)} mark price is <strong>$${asset.price}</strong>. Best delta-neutral setup today: <strong>${esc(asset.strategy)}</strong> yielding <strong>+${asset.bestSpread8h.toFixed(4)}% per 8h (${asset.estAprPct.toFixed(2)}% APR)</strong>.</p>
  </section>

  <div class="grid-2">
    <section class="card">
      <h2>Calculate Your ${esc(asset.symbol)} Funding Yield</h2>
      <div class="form-grid">
        <div><label for="fa-cap">Position Capital (USDT)</label><input id="fa-cap" type="number" value="2000" step="100"></div>
        <div><label for="fa-short">Short 8h Rate (%)</label><input id="fa-short" type="number" value="${asset.bestShortRate}" step="0.0005"></div>
        <div><label for="fa-long">Long / Spot 8h Rate (%)</label><input id="fa-long" type="number" value="${longRateForCalc}" step="0.0005"></div>
        <div><label for="fa-fee">Entry + Exit Fees (%)</label><input id="fa-fee" type="number" value="0.16" step="0.01"></div>
      </div>
      <div class="stats-grid">
        <div class="stat-box"><div class="stat-label">Net 8h Spread</div><div id="fa-out-spread" class="stat-val">+${sampleCalc.netSpread8hPct}%</div></div>
        <div class="stat-box"><div class="stat-label">Annualized APR</div><div id="fa-out-apr" class="stat-val pos">${sampleCalc.aprPct}%</div></div>
        <div class="stat-box"><div class="stat-label">Est. Daily USD</div><div id="fa-out-daily" class="stat-val">$${sampleCalc.dailyUsd}</div></div>
        <div class="stat-box"><div class="stat-label">Est. 30-Day USD</div><div id="fa-out-monthly" class="stat-val">$${sampleCalc.monthlyUsd}</div></div>
        <div class="stat-box"><div class="stat-label">Fee Breakeven</div><div id="fa-out-breakeven" class="stat-val">${sampleCalc.breakevenHours ?? 'N/A'}h</div></div>
      </div>
    </section>

    <section class="card">
      <h2>${esc(asset.pair)} Live Exchange Funding Rates (8h)</h2>
      <table>
        <thead><tr><th>Exchange</th><th>8h Funding Rate</th><th>Annualized</th></tr></thead>
        <tbody>
          ${Object.entries(asset.rates).map(([ex, r]) => `
          <tr>
            <td><strong>${esc(ex)}</strong></td>
            <td class="mono ${r >= 0 ? 'pos' : 'neg'}">${r >= 0 ? '+' : ''}${r.toFixed(4)}%</td>
            <td class="mono">${(r * 3 * 365).toFixed(2)}%</td>
          </tr>`).join('')}
        </tbody>
      </table>
      <p style="margin-top:14px;font-size:0.88rem;color:var(--muted);">
        Need grid bounds for ${esc(asset.symbol)} instead? Open the <a href="${basePath}/grid-calculator/${asset.slug}/">${esc(asset.symbol)} Grid Bot Profit Calculator</a>.
      </p>
    </section>
  </div>

  <section class="card">
    <h3>Compare Other Funding Arbitrage Pairs</h3>
    <div class="pill-list">
      ${snapshot.assets.filter((a) => a.symbol !== asset.symbol).slice(0, 12).map((a) => `<a class="pill" href="${basePath}/funding-arbitrage/${a.slug}/">${esc(a.symbol)} (${a.estAprPct}% APR)</a>`).join('')}
    </div>
  </section>`;

  writeDoc(`funding-arbitrage/${asset.slug}/index.html`, renderLayout({
    title: `${asset.symbol} Funding Rate Arbitrage Calculator (${asset.estAprPct}% APR) | OnChainTools`,
    description: `Live ${asset.pair} funding rate comparison across Bybit, Binance, Bitget & Gate. Calculate delta-neutral ${asset.symbol} funding arbitrage profit and fee breakeven hours.`,
    canonicalPath: relUrl,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [{
        '@type': 'Question',
        name: `What is the current ${asset.symbol} funding rate arbitrage spread?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `The top delta-neutral setup for ${asset.pair} is ${asset.strategy} with a net 8-hour spread of ${asset.bestSpread8h}% (${asset.estAprPct}% annualized APR before trading fees).`
        }
      }]
    },
    bodyHtml: body
  }));
}

// 3. Programmatic SEO: Grid Bot Calculator Pages (25 assets)
for (const asset of snapshot.assets) {
  const relUrl = `/grid-calculator/${asset.slug}/`;
  sitemapPaths.push(relUrl);
  const sampleGrid = calcGridBot({
    lowerPrice: asset.suggestedGridLow,
    upperPrice: asset.suggestedGridHigh,
    grids: 25,
    investmentUsd: 1000,
    makerFeePct: 0.02,
    leverage: 1
  });

  const body = `
  <section class="hero">
    <div class="badge" style="display:inline-block;margin-bottom:8px;">${esc(asset.pair)} · GRID BOT</div>
    <h1>${esc(asset.symbol)} Grid Bot Profit, Spacing &amp; Liquidation Calculator</h1>
    <p>Live ${esc(asset.pair)} price: <strong>$${asset.price}</strong>. Suggested 24h volatility range: <strong>$${asset.suggestedGridLow} – $${asset.suggestedGridHigh}</strong> (${sampleGrid.netGridPct}% net profit per grid fill at 25 grids).</p>
  </section>

  <section class="card">
    <h2>Configure ${esc(asset.pair)} Grid Parameters</h2>
    <div class="form-grid">
      <div><label for="gb-low">Lower Price ($)</label><input id="gb-low" type="number" value="${asset.suggestedGridLow}" step="any"></div>
      <div><label for="gb-high">Upper Price ($)</label><input id="gb-high" type="number" value="${asset.suggestedGridHigh}" step="any"></div>
      <div><label for="gb-grids">Number of Grids</label><input id="gb-grids" type="number" value="25" min="2" max="500"></div>
      <div><label for="gb-inv">Investment (USDT)</label><input id="gb-inv" type="number" value="1000" step="50"></div>
      <div><label for="gb-fee">Exchange Maker Fee (%)</label><input id="gb-fee" type="number" value="0.02" step="0.005"></div>
      <div><label for="gb-lev">Leverage (1x = Spot)</label><input id="gb-lev" type="number" value="1" min="1" max="50"></div>
    </div>
    <div class="stats-grid">
      <div class="stat-box"><div class="stat-label">Grid Step ($)</div><div id="gb-out-step" class="stat-val">$${sampleGrid.stepUsd}</div></div>
      <div class="stat-box"><div class="stat-label">Net Profit / Grid</div><div id="gb-out-netpct" class="stat-val pos">${sampleGrid.netGridPct}%</div></div>
      <div class="stat-box"><div class="stat-label">USDT / Trigger</div><div id="gb-out-profit" class="stat-val">$${sampleGrid.netProfitPerTriggerUsd}</div></div>
      <div class="stat-box"><div class="stat-label">Est. Liquidation</div><div id="gb-out-liq" class="stat-val">Spot (None)</div></div>
    </div>
    <p style="margin-top:14px;font-size:0.88rem;color:var(--muted);">
      Trading ${esc(asset.symbol)} perpetuals? Check live <a href="${basePath}/funding-arbitrage/${asset.slug}/">${esc(asset.symbol)} Funding Rate Arbitrage spreads</a>.
    </p>
  </section>

  <section class="card" style="margin-top:18px;">
    <h3>Other Pair Grid Calculators</h3>
    <div class="pill-list">
      ${snapshot.assets.filter((a) => a.symbol !== asset.symbol).slice(0, 12).map((a) => `<a class="pill" href="${basePath}/grid-calculator/${a.slug}/">${esc(a.symbol)} Grid</a>`).join('')}
    </div>
  </section>`;

  writeDoc(`grid-calculator/${asset.slug}/index.html`, renderLayout({
    title: `${asset.symbol} Grid Bot Calculator — Step Profit & Liquidation (${asset.pair})`,
    description: `Calculate ${asset.pair} grid bot net profit per grid after maker fees, optimal grid count for $${asset.suggestedGridLow}–$${asset.suggestedGridHigh}, and futures liquidation price.`,
    canonicalPath: relUrl,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `${asset.symbol} Grid Bot Calculator`,
      url: `${siteUrl}${relUrl}`,
      applicationCategory: 'FinanceApplication'
    },
    bodyHtml: body
  }));
}

// 4. Programmatic SEO: USDT Fee Route Pages (6 networks)
for (const route of snapshot.usdtRoutes) {
  const relUrl = `/usdt-fees/${route.slug}/`;
  sitemapPaths.push(relUrl);

  const body = `
  <section class="hero">
    <div class="badge" style="display:inline-block;margin-bottom:8px;">USDT FEES · ${esc(route.network.toUpperCase())}</div>
    <h1>USDT ${esc(route.network)} Withdrawal &amp; Gas Fee Calculator</h1>
    <p>Compare ${esc(route.network)} USDT withdrawal fees across Binance ($${route.binanceFee}), Bybit ($${route.bybitFee}), OKX ($${route.okxFee}), and Bitget ($${route.bitgetFee}) vs ~$${route.avgChainGasUsd} direct wallet gas (~${route.confirmSec}s confirmation).</p>
  </section>

  <section class="card">
    <div style="max-width:260px;margin-bottom:14px;">
      <label for="uf-amount">USDT Transfer Amount</label>
      <input id="uf-amount" type="number" value="500" step="50">
    </div>
    <table>
      <thead><tr><th>Source</th><th>Fixed Fee (USDT)</th><th>Net Received</th><th>Effective Cost %</th></tr></thead>
      <tbody>
        <tr data-fee-usd="${route.binanceFee}"><td><strong>Binance Withdrawal</strong></td><td class="mono">$${route.binanceFee.toFixed(2)}</td><td class="mono pos uf-net">$0</td><td class="mono uf-pct">0%</td></tr>
        <tr data-fee-usd="${route.bybitFee}"><td><strong>Bybit Withdrawal</strong></td><td class="mono">$${route.bybitFee.toFixed(2)}</td><td class="mono pos uf-net">$0</td><td class="mono uf-pct">0%</td></tr>
        <tr data-fee-usd="${route.okxFee}"><td><strong>OKX Withdrawal</strong></td><td class="mono">$${route.okxFee.toFixed(2)}</td><td class="mono pos uf-net">$0</td><td class="mono uf-pct">0%</td></tr>
        <tr data-fee-usd="${route.bitgetFee}"><td><strong>Bitget Withdrawal</strong></td><td class="mono">$${route.bitgetFee.toFixed(2)}</td><td class="mono pos uf-net">$0</td><td class="mono uf-pct">0%</td></tr>
        <tr data-fee-usd="${route.avgChainGasUsd}"><td><strong>Direct Self-Custody Wallet Gas</strong></td><td class="mono">~$${route.avgChainGasUsd}</td><td class="mono pos uf-net">$0</td><td class="mono uf-pct">0%</td></tr>
      </tbody>
    </table>
    <div class="pill-list" style="margin-top:16px;">
      ${snapshot.usdtRoutes.map((r) => `<a class="pill" href="${basePath}/usdt-fees/${r.slug}/">${esc(r.network)}</a>`).join('')}
    </div>
  </section>`;

  writeDoc(`usdt-fees/${route.slug}/index.html`, renderLayout({
    title: `USDT ${route.network} Fee Calculator — Exchange Withdrawal & Gas Cost`,
    description: `Compare USDT ${route.network} withdrawal fees on Binance, Bybit, OKX, Bitget and on-chain wallet gas cost (~$${route.avgChainGasUsd}).`,
    canonicalPath: relUrl,
    jsonLd: null,
    bodyHtml: body
  }));
}

// 5. Generate sitemap.xml & update STATE.json
const lastmod = snapshot.updatedAt.slice(0, 10);
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map((p) => `  <url><loc>${siteUrl}${p}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
writeDoc('sitemap.xml', sitemapXml);

const statePath = path.join(ROOT, 'STATE.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
state.pagesGenerated = sitemapPaths.length;
state.lastRunAt = new Date().toISOString();
state.lastRunStatus = 'built';
fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');

console.log(`[build] Generated ${sitemapPaths.length} static pages into docs/`);
