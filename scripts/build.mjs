import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const siteUrl = config.siteUrl.replace(/\/$/, '');
const basePath = new URL(siteUrl).pathname.replace(/\/$/, ''); // "/onchain-tools"
const workerUrl = (config.workerUrl || '').replace(/\/$/, '');
const apiBaseDisplay = workerUrl || 'https://directusdt-api.<your-subdomain>.workers.dev';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function writeOut(relPath, content) {
  const full = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function layout({ title, description, canonicalPath, bodyHtml, showNav = true }) {
  const clientCfg = {
    basePath,
    siteUrl,
    workerUrl,
    platformWallet: config.payment.platformWallet,
    plans: config.plans
  };
  const noticeHtml = !workerUrl && showNav
    ? `<div class="notice"><div class="wrap">Live Worker backend is pending deployment — UI runs in preview mode until <code>node scripts/deploy-worker.mjs</code> sets <code>workerUrl</code>.</div></div>`
    : '';
  const navHtml = showNav ? `
  <header class="nav">
    <div class="wrap nav-inner">
      <a class="logo" href="${basePath}/"><span class="logo-mark"></span>DirectUSDT</a>
      <nav class="nav-links">
        <a href="${basePath}/docs/telegram-bot-usdt-trc20-python/">Docs</a>
        <a href="${basePath}/#pricing">Pricing</a>
        <a href="${basePath}/dashboard/">Dashboard</a>
        <a href="${esc(config.repoUrl)}">GitHub</a>
      </nav>
    </div>
  </header>${noticeHtml}` : '';

  const footerHtml = showNav ? `
  <footer class="footer">
    <div class="wrap footer-inner">
      <div>DirectUSDT — Non-custodial USDT (TRC-20) checkout &amp; webhook API. Funds settle directly to each merchant's TRON wallet.</div>
      <div><a href="${basePath}/docs/webhook-hmac-verification/">Security</a> · <a href="${basePath}/dashboard/">Dashboard</a> · <a href="${basePath}/sitemap.xml">Sitemap</a></div>
    </div>
  </footer>` : '';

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
  <link rel="stylesheet" href="${basePath}/assets/styles.css">
</head>
<body>
  ${navHtml}
  ${bodyHtml}
  ${footerHtml}
  <script>window.DU_CONFIG=${JSON.stringify(clientCfg)};</script>
  <script src="${basePath}/assets/qr.js"></script>
  <script src="${basePath}/assets/app.js"></script>
</body>
</html>`;
}

// Clean previous generated directories
for (const dir of ['assets', 'pay', 'dashboard', 'docs']) {
  fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
}
fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'src', 'client', 'styles.css'), path.join(ROOT, 'assets', 'styles.css'));
fs.copyFileSync(path.join(ROOT, 'src', 'client', 'qr.js'), path.join(ROOT, 'assets', 'qr.js'));
fs.copyFileSync(path.join(ROOT, 'src', 'client', 'app.js'), path.join(ROOT, 'assets', 'app.js'));
writeOut('.nojekyll', '');
writeOut(`${config.indexNowKey}.txt`, config.indexNowKey);
writeOut('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);

const sitemapPaths = ['/'];

// 1. Landing Page (index.html)
const pySnippet = `from directusdt import DirectUSDT

client = DirectUSDT(api_key="du_live_...", base_url="${apiBaseDisplay}")
invoice = client.create_invoice(
    amount_usdt=15.00,
    order_id="tg_user_4921",
    title="VPN Plan — 30 days",
)
# Send invoice["checkoutUrl"] to your Telegram user`;

const jsSnippet = `import { DirectUSDT } from './directusdt.mjs';

const du = new DirectUSDT({ apiKey: 'du_live_...', baseUrl: '${apiBaseDisplay}' });
const invoice = await du.createInvoice({
  amountUsdt: 15.00,
  orderId: 'order_4921',
  title: 'VPN Plan — 30 days'
});
console.log(invoice.checkoutUrl);`;

const curlSnippet = `curl -X POST "${apiBaseDisplay}/v1/invoices" \\
  -H "Authorization: Bearer du_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{"amountUsdt":15,"orderId":"order_4921","title":"VPN Plan"}'`;

const homeBody = `
<main class="wrap">
  <section class="split">
    <div>
      <div class="eyebrow">TRON · TRC-20 · Non-Custodial API</div>
      <h1>Accept USDT TRC-20 directly to your own wallet.</h1>
      <p class="lead">No KYC, no escrow, no percentage fees. Create an invoice in one HTTP request, send the hosted checkout link to your buyer, and receive an HMAC-signed webhook (or direct Telegram alert) when confirmed on TRON.</p>

      <div class="panel" style="margin-bottom:24px;">
        <h3 style="margin-bottom:10px;">Generate API Key (10 free invoices)</h3>
        <form id="form-register">
          <div class="field">
            <label for="reg-tron">Your TRON Wallet Address (USDT TRC-20, starts with T)</label>
            <input id="reg-tron" type="text" required placeholder="T...">
          </div>
          <div class="cols-2">
            <div class="field">
              <label for="reg-brand">Store / Bot Name</label>
              <input id="reg-brand" type="text" placeholder="Acme VPN Bot">
            </div>
            <div class="field">
              <label for="reg-webhook">Webhook or Telegram Bot URL (optional)</label>
              <input id="reg-webhook" type="url" placeholder="https://api.example.com/webhook">
            </div>
          </div>
          <div class="field-row">
            <button id="btn-reg-submit" type="submit" class="btn">Create API Key</button>
            <a class="btn btn-secondary" href="${basePath}/dashboard/">Open Dashboard</a>
          </div>
          <div id="reg-output" style="display:none;"></div>
        </form>
      </div>

      <div class="code-in-tabs">
        <div class="tabs">
          <button type="button" class="tab-btn active" data-tab="py">Python (aiogram)</button>
          <button type="button" class="tab-btn" data-tab="js">Node.js</button>
          <button type="button" class="tab-btn" data-tab="curl">cURL</button>
        </div>
        <div data-tab-panel="py"><pre><code>${esc(pySnippet)}</code></pre></div>
        <div data-tab-panel="js" style="display:none;"><pre><code>${esc(jsSnippet)}</code></pre></div>
        <div data-tab-panel="curl" style="display:none;"><pre><code>${esc(curlSnippet)}</code></pre></div>
      </div>
    </div>

    <div>
      <div class="checkout-sheet" id="demo-sheet" data-paid="0">
        <div class="checkout-head">
          <div>
            <div class="checkout-merchant">Acme VPN Bot · Demo</div>
            <div class="checkout-title">30-Day Subscription</div>
          </div>
          <div class="checkout-amount-block">
            <div class="checkout-amount">15.0427</div>
            <div class="net-lock"><span class="dot dot-teal"></span>USDT · TRC-20</div>
          </div>
        </div>
        <div class="checkout-body">
          <div class="qr-frame" id="demo-qr"></div>
          <label>Send exact amount</label>
          <div class="copy-field">
            <span class="copy-field-val" id="demo-amt-val">15.0427</span>
            <button type="button" class="btn btn-secondary btn-sm" data-copy="#demo-amt-val">Copy</button>
          </div>
          <label>TRON recipient address</label>
          <div class="copy-field">
            <span class="copy-field-val" id="demo-addr-val">${esc(config.payment.platformWallet)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-copy="#demo-addr-val">Copy</button>
          </div>
          <button type="button" id="btn-demo-simulate" class="btn btn-secondary" style="width:100%;margin-top:4px;">Simulate payment</button>
        </div>
        <div class="status-bar" id="demo-status">
          <span id="demo-status-text"><span class="dot dot-teal" style="margin-right:6px;"></span>Waiting for TRC-20 transfer</span>
          <span class="mono" id="demo-timer">29:48</span>
        </div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="cols-3">
      <div>
        <h3>Zero Custody</h3>
        <p style="color:var(--ink-secondary);margin:0;">Every buyer pays directly into your own Trust Wallet or TronLink address. DirectUSDT never holds merchant balances or freezes withdrawals.</p>
      </div>
      <div>
        <h3>Server-Side Anti-Replay</h3>
        <p style="color:var(--ink-secondary);margin:0;">Each invoice locks a unique 4-decimal micro-amount for 30 minutes, enforces <code>block_timestamp &gt;= createdAt</code>, and permanently burns redeemed <code>txID</code> hashes in KV.</p>
      </div>
      <div>
        <h3>Direct Telegram Alerts</h3>
        <p style="color:var(--ink-secondary);margin:0;">Paste your own HTTPS webhook endpoint for HMAC-SHA256 payloads, or paste a Telegram Bot <code>sendMessage</code> URL for instant payment pings without a server.</p>
      </div>
    </div>
  </section>

  <section id="pricing" class="section">
    <h2>Pricing</h2>
    <p style="color:var(--ink-secondary);margin:0 0 20px;">Flat credit packs paid directly in USDT (TRC-20) — 0% commission on your revenue.</p>
    <div class="cols-3">
      <div class="panel">
        <h3>Free</h3>
        <div class="price-num">$0</div>
        <div class="price-meta">10 confirmed invoices included</div>
        <ul class="plain-list">
          <li>Hosted Stripe-style checkout link</li>
          <li>HMAC webhooks &amp; Telegram alerts</li>
          <li>Full anti-replay txID verification</li>
        </ul>
      </div>
      <div class="panel" style="border-color:var(--ink);">
        <h3>Starter 300</h3>
        <div class="price-num">$12</div>
        <div class="price-meta">300 invoice credits ($0.04 / payment)</div>
        <ul class="plain-list">
          <li>Credits never expire</li>
          <li>Removes "Powered by DirectUSDT"</li>
          <li>Instant top-up in Dashboard</li>
        </ul>
      </div>
      <div class="panel">
        <h3>Growth 1500</h3>
        <div class="price-num">$39</div>
        <div class="price-meta">1,500 invoice credits ($0.026 / payment)</div>
        <ul class="plain-list">
          <li>Credits never expire</li>
          <li>White-label checkout sheet</li>
          <li>High-concurrency bots &amp; shops</li>
        </ul>
      </div>
    </div>
  </section>

  <section class="section">
    <h2>Integration Guides</h2>
    <div class="cols-2">
      <div><a href="${basePath}/docs/telegram-bot-usdt-trc20-python/">Accept USDT TRC-20 in a Python Telegram Bot (aiogram 3)</a></div>
      <div><a href="${basePath}/docs/nodejs-usdt-webhook-integration/">Node.js USDT TRC-20 Checkout &amp; Webhook Verification</a></div>
      <div><a href="${basePath}/docs/accept-usdt-trc20-without-kyc/">How Non-Custodial USDT TRC-20 Invoicing Works (No KYC)</a></div>
      <div><a href="${basePath}/docs/telegram-direct-payment-alerts/">Receive Instant Telegram Payment Alerts Without a Server</a></div>
      <div><a href="${basePath}/docs/webhook-hmac-verification/">Security Model: Anti-Replay txID Burning &amp; HMAC Signatures</a></div>
    </div>
  </section>
</main>`;

writeOut('index.html', layout({
  title: 'DirectUSDT — Non-Custodial USDT TRC-20 Checkout & Webhook API',
  description: 'Accept USDT TRC-20 payments directly to your own TRON wallet with zero KYC, zero escrow, unique micro-amount anti-replay verification, and HMAC webhooks.',
  canonicalPath: '/',
  bodyHtml: homeBody
}));

// 2. Hosted Checkout Page (pay/index.html)
const payBody = `
<main class="checkout-shell" id="pay-sheet">
  <div style="text-align:center;margin-bottom:14px;">
    <a class="logo" href="${basePath}/"><span class="logo-mark"></span>DirectUSDT</a>
  </div>
  <div id="pay-error" class="callout callout-err" style="display:none;"></div>
  <div id="pay-content" style="display:none;">
    <div class="checkout-sheet">
      <div class="checkout-head">
        <div>
          <div class="checkout-merchant" id="pay-merchant">Merchant</div>
          <div class="checkout-title" id="pay-title">Order Payment</div>
        </div>
        <div class="checkout-amount-block">
          <div class="checkout-amount" id="pay-amount">0.0000 USDT</div>
          <div class="net-lock"><span class="dot dot-teal"></span>TRON · TRC-20</div>
        </div>
      </div>

      <div class="checkout-body" id="pay-active-box">
        <div class="qr-frame" id="pay-qr"></div>
        <label>Send exact amount (do not round)</label>
        <div class="copy-field">
          <span class="copy-field-val" id="pay-exact-val">-</span>
          <button type="button" class="btn btn-secondary btn-sm" data-copy="#pay-exact-val">Copy</button>
        </div>
        <label>TRON TRC-20 address</label>
        <div class="copy-field">
          <span class="copy-field-val" id="pay-addr-val">-</span>
          <button type="button" class="btn btn-secondary btn-sm" data-copy="#pay-addr-val">Copy</button>
        </div>
        <button type="button" id="btn-pay-check" class="btn btn-secondary" style="width:100%;margin-top:4px;">Check payment status</button>
      </div>

      <div class="checkout-body" id="pay-paid-box" style="display:none;text-align:center;">
        <div style="font-size:16px;font-weight:600;margin-bottom:6px;">Payment Confirmed</div>
        <p style="color:var(--ink-secondary);margin:0 0 12px;font-size:13px;">Your USDT (TRC-20) transfer has been confirmed on-chain.</p>
        <div class="mono" style="font-size:12px;margin-bottom:14px;">TX: <a id="pay-tx-link" target="_blank" rel="noopener" href="#">-</a></div>
        <a id="pay-return-link" class="btn" style="display:none;" href="#">Return to merchant</a>
      </div>

      <div class="status-bar" id="pay-status-bar">
        <span id="pay-status-text"><span class="dot dot-teal" style="margin-right:6px;"></span>Waiting for TRC-20 transfer</span>
        <span class="mono" id="pay-timer">--:--</span>
      </div>
    </div>
    <div id="pay-branding" style="text-align:center;margin-top:12px;font-size:11.5px;color:var(--ink-muted);">
      Powered by <a href="${basePath}/">DirectUSDT</a> · Non-custodial TRC-20 checkout
    </div>
  </div>
</main>`;

sitemapPaths.push('/pay/');
writeOut('pay/index.html', layout({
  title: 'Checkout — DirectUSDT',
  description: 'Secure non-custodial USDT TRC-20 checkout sheet.',
  canonicalPath: '/pay/',
  bodyHtml: payBody,
  showNav: false
}));

// 3. Merchant Dashboard (dashboard/index.html)
const dashBody = `
<main class="wrap" style="padding:36px 24px 56px;">
  <h1 style="font-size:26px;margin-bottom:6px;">Merchant Dashboard</h1>
  <p style="color:var(--ink-secondary);margin:0 0 20px;">Manage credits, webhook URL, payment links, and recent confirmed USDT (TRC-20) invoices.</p>

  <div class="panel" style="max-width:600px;margin-bottom:20px;">
    <form id="dash-login-form" class="field-row">
      <div style="flex:1;">
        <label for="dash-api-key">API Key (du_live_...)</label>
        <input id="dash-api-key" type="text" required placeholder="du_live_...">
      </div>
      <button type="submit" class="btn" style="margin-top:19px;">Load</button>
    </form>
    <div id="dash-msg" style="display:none;"></div>
  </div>

  <div id="dash-panel" style="display:none;">
    <div class="cols-3" style="margin-bottom:20px;">
      <div class="panel">
        <div style="font-size:12px;color:var(--ink-muted);">Credits Remaining</div>
        <div id="d-credits" class="price-num">0</div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button type="button" class="btn btn-sm" data-topup="starter">+300 ($12)</button>
          <button type="button" class="btn btn-secondary btn-sm" data-topup="growth">+1,500 ($39)</button>
        </div>
      </div>
      <div class="panel">
        <div style="font-size:12px;color:var(--ink-muted);">Confirmed Paid Invoices</div>
        <div id="d-paid-count" class="price-num">0</div>
        <div class="mono" style="font-size:12px;color:var(--ink-muted);">Plan: <span id="d-plan">free</span></div>
      </div>
      <div class="panel">
        <div style="font-size:12px;color:var(--ink-muted);">Settlement Wallet</div>
        <div id="d-wallet" class="mono" style="font-size:11.5px;word-break:break-all;margin:8px 0;">-</div>
        <div class="mono" style="font-size:11.5px;color:var(--ink-muted);">ID: <span id="d-merchant-id">-</span></div>
      </div>
    </div>

    <div class="cols-2" style="margin-bottom:20px;">
      <div class="panel">
        <h3 style="margin-bottom:10px;">Create Payment Link (No Code)</h3>
        <form id="dash-invoice-form">
          <div class="cols-2">
            <div class="field"><label for="inv-amount">Amount (USDT)</label><input id="inv-amount" type="number" step="0.01" min="0.5" value="10" required></div>
            <div class="field"><label for="inv-order">Order ID</label><input id="inv-order" type="text" placeholder="ord_101"></div>
          </div>
          <div class="field"><label for="inv-title">Item Title</label><input id="inv-title" type="text" placeholder="Pro Access"></div>
          <button type="submit" class="btn">Generate Checkout URL</button>
          <div id="dash-inv-out" style="display:none;"></div>
        </form>
      </div>

      <div class="panel">
        <h3 style="margin-bottom:10px;">Webhook &amp; Branding Settings</h3>
        <form id="dash-settings-form">
          <div class="field"><label for="d-brand">Merchant / Bot Name</label><input id="d-brand" type="text"></div>
          <div class="field"><label for="d-webhook-url">HTTPS Webhook URL (or Telegram sendMessage URL)</label><input id="d-webhook-url" type="url" placeholder="https://..."></div>
          <div class="field"><label>Webhook Signing Secret (HMAC-SHA256)</label><div id="d-whsec" class="mono" style="font-size:11.5px;word-break:break-all;padding:8px;background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius);">-</div></div>
          <button type="submit" class="btn btn-secondary">Save Settings</button>
        </form>
      </div>
    </div>

    <div class="panel">
      <h3 style="margin-bottom:10px;">Recent Invoices</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Invoice</th><th>Order / Title</th><th>Exact Amount</th><th>Status</th><th>TX</th></tr></thead>
          <tbody id="d-invoices-body"></tbody>
        </table>
      </div>
    </div>
  </div>
</main>`;

sitemapPaths.push('/dashboard/');
writeOut('dashboard/index.html', layout({
  title: 'Dashboard — DirectUSDT',
  description: 'Manage your DirectUSDT API key, invoice credits, webhook URL, and non-custodial TRC-20 payment links.',
  canonicalPath: '/dashboard/',
  bodyHtml: dashBody
}));

// 4. Developer Documentation Pages (5 SEO-focused technical guides)
const DOC_PAGES = [
  {
    slug: 'telegram-bot-usdt-trc20-python',
    title: 'Accept USDT TRC-20 in a Python Telegram Bot (aiogram 3)',
    desc: 'Zero-dependency Python guide to generate non-custodial USDT TRC-20 payment links in aiogram 3 and receive instant confirmation webhooks.',
    body: `
      <p>Adding USDT (TRC-20) checkout to a Telegram bot normally requires registering a business with a custodial processor and giving up KYC documents. With DirectUSDT, funds go straight to your own Trust Wallet or TronLink address.</p>
      <h2>1. Install the zero-dependency helper</h2>
      <p>Copy <code>sdk/python/directusdt.py</code> from the <a href="${esc(config.repoUrl)}">GitHub repository</a> into your bot folder. No external packages are required — it uses Python's standard library <code>urllib.request</code>.</p>
      <h2>2. Create an invoice inside an aiogram handler</h2>
      <pre><code>from aiogram import Router, types
from directusdt import DirectUSDT

du = DirectUSDT(api_key="du_live_...", base_url="${apiBaseDisplay}")
router = Router()

@router.message(lambda m: m.text == "/buy")
async def buy_handler(msg: types.Message):
    inv = du.create_invoice(
        amount_usdt=15.0,
        order_id=f"tg_{msg.from_user.id}",
        title="30-Day Access",
    )
    await msg.answer(
        f"Send exactly {inv['exactAmountUsdt']} USDT (TRC-20):\\n{inv['checkoutUrl']}"
    )</code></pre>
      <h2>3. Confirm payment via webhook or polling</h2>
      <p>Verify incoming <code>X-DirectUSDT-Signature</code> headers with <code>verify_webhook_signature()</code> or call <code>du.verify_invoice(inv["id"])</code> after the user clicks "I paid".</p>`
  },
  {
    slug: 'nodejs-usdt-webhook-integration',
    title: 'Node.js USDT TRC-20 Checkout & Webhook Verification',
    desc: 'Accept non-custodial USDT TRC-20 payments in Node.js >= 20, Cloudflare Workers, or Express with HMAC-SHA256 webhook signature verification.',
    body: `
      <p>Use <code>sdk/js/directusdt.mjs</code> to create TRC-20 invoices and verify webhooks using standard WebCrypto — works identically on Node.js, Bun, Deno, and Cloudflare Workers.</p>
      <h2>Create an invoice</h2>
      <pre><code>import { DirectUSDT, verifyWebhookSignature } from './directusdt.mjs';

const du = new DirectUSDT({ apiKey: process.env.DU_API_KEY, baseUrl: '${apiBaseDisplay}' });
const inv = await du.createInvoice({ amountUsdt: 25, orderId: 'sub_8841', title: 'Pro Plan' });
// Redirect user to inv.checkoutUrl</code></pre>
      <h2>Verify webhook signature</h2>
      <pre><code>const rawBody = await req.text();
const ok = await verifyWebhookSignature(
  process.env.DU_WEBHOOK_SECRET,
  req.headers.get('X-DirectUSDT-Signature'),
  rawBody
);
if (!ok) return new Response('Invalid signature', { status: 401 });</code></pre>`
  },
  {
    slug: 'accept-usdt-trc20-without-kyc',
    title: 'How Non-Custodial USDT TRC-20 Invoicing Works (No KYC)',
    desc: 'Architecture overview of non-custodial TRC-20 invoicing using unique 4-decimal micro-amounts, timestamp enforcement, and permanent txID burning.',
    body: `
      <p>Because TRON TRC-20 token transfers rarely include a Memo field in mobile wallets (Trust Wallet, Exodus, Binance withdrawals), matching an incoming payment to a specific order requires deterministic disambiguation.</p>
      <h2>How DirectUSDT matches every transfer reliably</h2>
      <ol>
        <li>When an invoice for <code>15.00 USDT</code> is created, the server reserves a unique 4-decimal offset (for example <code>15.0427 USDT</code>) on your wallet address for 30 minutes via Cloudflare KV lock keys.</li>
        <li>The hosted checkout sheet displays the exact amount, a crisp SVG QR code, and polls TronGrid for confirmed official Tether contract (<code>TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t</code>) transfers.</li>
        <li>Once matched, the exact <code>transaction_id</code> is permanently written to <code>used_tx:&lt;txId&gt;</code> in KV with no expiration, preventing reuse forever.</li>
      </ol>`
  },
  {
    slug: 'telegram-direct-payment-alerts',
    title: 'Receive Instant Telegram Payment Alerts Without a Server',
    desc: 'Use a Telegram Bot API sendMessage URL directly as your DirectUSDT webhook URL to get instant payment confirmations on your phone with zero backend code.',
    body: `
      <p>If you sell digital goods manually or run a small bot without an HTTPS server, DirectUSDT can push payment confirmations directly to your Telegram chat.</p>
      <h2>Setup in 60 seconds</h2>
      <ol>
        <li>Create a bot via <code>@BotFather</code> and copy the bot token.</li>
        <li>Send one message to your bot and get your numeric <code>chat_id</code>.</li>
        <li>In the DirectUSDT <a href="${basePath}/dashboard/">Dashboard</a>, paste this URL into the <strong>Webhook URL</strong> field:</li>
      </ol>
      <pre><code>https://api.telegram.org/bot&lt;BOT_TOKEN&gt;/sendMessage?chat_id=&lt;CHAT_ID&gt;</code></pre>
      <p>When a transfer confirms on TRON, DirectUSDT automatically formats a clean message containing the exact USDT amount, Order ID, and TRON transaction hash.</p>`
  },
  {
    slug: 'webhook-hmac-verification',
    title: 'Security Model: Anti-Replay txID Burning & HMAC Signatures',
    desc: 'Detailed breakdown of DirectUSDT server-side protections against reused Tronscan hashes, fake token contracts, and forged webhook payloads.',
    body: `
      <p>All payment verification, API key hashing, credit accounting, and replay protection execute server-side on Cloudflare Workers + KV. Browser DevTools cannot unlock invoices or grant credits.</p>
      <h2>Three layers of txID replay defense</h2>
      <ul>
        <li><strong>Contract check:</strong> Only transfers emitted by official Tether USDT TRC-20 (<code>TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t</code>) are accepted.</li>
        <li><strong>Timestamp window:</strong> Only transactions with <code>block_timestamp &gt;= invoice.createdAtMs - 15000</code> qualify, rejecting historical Tronscan hashes.</li>
        <li><strong>Permanent burn:</strong> Every redeemed transaction hash is stored forever under <code>used_tx:&lt;txId&gt;</code> in server KV without TTL.</li>
      </ul>
      <h2>HMAC-SHA256 webhook signature</h2>
      <p>Every HTTPS webhook request includes <code>X-DirectUSDT-Signature: t=&lt;unix_ts&gt;,v1=&lt;hex&gt;</code>, computed over <code>&lt;unix_ts&gt;.&lt;raw_json_body&gt;</code> using your merchant's <code>webhookSecret</code>.</p>`
  }
];

for (const doc of DOC_PAGES) {
  const rel = `/docs/${doc.slug}/`;
  sitemapPaths.push(rel);
  writeOut(`docs/${doc.slug}/index.html`, layout({
    title: `${doc.title} | DirectUSDT`,
    description: doc.desc,
    canonicalPath: rel,
    bodyHtml: `
    <main class="wrap">
      <article class="doc-article">
        <div class="eyebrow"><a href="${basePath}/">DirectUSDT</a> / Docs</div>
        <h1>${esc(doc.title)}</h1>
        ${doc.body}
        <div class="callout" style="margin-top:28px;">
          Ready to test? <a href="${basePath}/">Create a free API key (10 invoices included)</a> or open the <a href="${basePath}/dashboard/">Merchant Dashboard</a>.
        </div>
      </article>
    </main>`
  }));
}

// 5. sitemap.xml
const lastmod = new Date().toISOString().slice(0, 10);
writeOut('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map((p) => `  <url><loc>${siteUrl}${p}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`);

const statePath = path.join(ROOT, 'STATE.json');
if (fs.existsSync(statePath)) {
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  state.pagesGenerated = sitemapPaths.length;
  state.lastRunAt = new Date().toISOString();
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

console.log(`[build] Generated ${sitemapPaths.length} DirectUSDT static pages into repository root`);
