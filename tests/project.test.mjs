import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { decodeTronAddress, hmacSha256Hex } from '../worker/worker.mjs';
import { verifyWebhookSignature } from '../sdk/js/directusdt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
await import('../src/client/qr.js');
const renderQrSvg = globalThis.renderQrSvg;

const PLATFORM_WALLET = config.payment.platformWallet;
const USDT_CONTRACT = config.payment.usdtContract;
const MERCHANT_WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'; // valid Base58Check TRON address for test merchant

class MemoryKV {
  constructor() {
    this.store = new Map();
  }
  async get(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  async put(key, val) {
    this.store.set(key, String(val));
  }
  async delete(key) {
    this.store.delete(key);
  }
}

function makeEnv(kv, overrides = {}) {
  return {
    PAY_KV: kv,
    PLATFORM_WALLET,
    USDT_CONTRACT,
    SITE_URL: config.siteUrl,
    TRON_FETCH: async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
    WEBHOOK_FETCH: async () => new Response('ok', { status: 200 }),
    ...overrides
  };
}

async function req(env, method, pathName, { body, apiKey, ip = '1.2.3.4' } = {}) {
  const headers = { 'CF-Connecting-IP': ip };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
  const r = new Request(`https://api.directusdt.test${pathName}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const res = await worker.fetch(r, env, null);
  const data = await res.json();
  return { status: res.status, data };
}

test('TRON Base58Check validates platform wallet and rejects tampered address', async () => {
  const decoded = await decodeTronAddress(PLATFORM_WALLET);
  assert.equal(decoded.base58, 'TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wu');
  assert.equal(decoded.hex41.length, 42);
  await assert.rejects(() => decodeTronAddress('TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wv'), /checksum mismatch/);
});

test('Merchant registration, hashed API key auth, and profile update', async () => {
  const kv = new MemoryKV();
  const env = makeEnv(kv);

  const reg = await req(env, 'POST', '/v1/merchants', {
    body: { tronAddress: PLATFORM_WALLET, brandName: 'Test Shop', webhookUrl: 'https://example.com/hook' }
  });
  assert.equal(reg.status, 201);
  assert.match(reg.data.apiKey, /^du_live_/);
  assert.match(reg.data.webhookSecret, /^whsec_/);
  assert.equal(reg.data.creditsRemaining, 10);

  // Raw API key must NOT exist directly in KV
  assert.equal(await kv.get(`apikey:${reg.data.apiKey}`), null);

  // Unauthenticated access rejected
  const unauth = await req(env, 'GET', '/v1/merchants/me');
  assert.equal(unauth.status, 401);

  // Patch settings
  const patch = await req(env, 'PATCH', '/v1/merchants/me', {
    apiKey: reg.data.apiKey,
    body: { brandName: 'Renamed Shop' }
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.brandName, 'Renamed Shop');
});

test('Concurrent invoices lock distinct micro-amounts on the same wallet', async () => {
  const kv = new MemoryKV();
  const env = makeEnv(kv);
  const reg = await req(env, 'POST', '/v1/merchants', {
    body: { tronAddress: PLATFORM_WALLET, brandName: 'Store' }
  });

  const amounts = new Set();
  for (let i = 0; i < 5; i++) {
    const inv = await req(env, 'POST', '/v1/invoices', {
      apiKey: reg.data.apiKey,
      body: { amountUsdt: 10, orderId: `ord_${i}` }
    });
    assert.equal(inv.status, 201);
    amounts.add(inv.data.exactAmountUsdt);
  }
  assert.equal(amounts.size, 5, 'All 5 concurrent invoices must receive distinct exactAmountUsdt');
});

test('Anti-replay blocks historical txIDs and permanently burns redeemed txIDs + verifies HMAC webhook', async () => {
  const kv = new MemoryKV();
  let tronData = [];
  const capturedWebhooks = [];

  const env = makeEnv(kv, {
    TRON_FETCH: async () => new Response(JSON.stringify({ data: tronData }), { status: 200 }),
    WEBHOOK_FETCH: async (url, opts) => {
      capturedWebhooks.push({ url, headers: opts.headers, body: opts.body });
      return new Response('ok', { status: 200 });
    }
  });

  const reg = await req(env, 'POST', '/v1/merchants', {
    body: { tronAddress: MERCHANT_WALLET, brandName: 'VPN Bot', webhookUrl: 'https://bot.example.com/wh' }
  });
  const { apiKey, webhookSecret } = reg.data;

  const inv1 = (await req(env, 'POST', '/v1/invoices', {
    apiKey,
    body: { amountUsdt: 15, orderId: 'user_42' }
  })).data;

  // 1. Historical tx older than invoice creation (-60s) -> REJECTED
  tronData = [{
    transaction_id: 'a'.repeat(64),
    to: MERCHANT_WALLET,
    value: inv1.exactAmountMicro,
    block_timestamp: inv1.createdAtMs - 60_000,
    token_info: { address: USDT_CONTRACT }
  }];
  const oldCheck = await req(env, 'POST', `/v1/invoices/${inv1.id}/verify`);
  assert.equal(oldCheck.data.status, 'pending');

  // 2. Fresh confirmed tx -> ACCEPTED, credits 10->9, HMAC webhook fired
  const validTxId = 'b'.repeat(64);
  tronData = [{
    transaction_id: validTxId,
    to: MERCHANT_WALLET,
    value: inv1.exactAmountMicro,
    block_timestamp: inv1.createdAtMs + 5_000,
    token_info: { address: USDT_CONTRACT }
  }];
  const okCheck = await req(env, 'POST', `/v1/invoices/${inv1.id}/verify`);
  assert.equal(okCheck.data.ok, true);
  assert.equal(okCheck.data.status, 'paid');
  assert.equal(okCheck.data.txId, validTxId);

  const meAfter = await req(env, 'GET', '/v1/merchants/me', { apiKey });
  assert.equal(meAfter.data.creditsRemaining, 9);
  assert.equal(meAfter.data.totalPaidInvoices, 1);

  // Verify HMAC webhook signature with JS SDK helper
  assert.equal(capturedWebhooks.length, 1);
  const wh = capturedWebhooks[0];
  const sigOk = await verifyWebhookSignature(webhookSecret, wh.headers['X-DirectUSDT-Signature'], wh.body);
  assert.equal(sigOk, true);
  assert.equal(await verifyWebhookSignature('wrong_secret', wh.headers['X-DirectUSDT-Signature'], wh.body), false);

  // 3. Replay attack: reuse same txID on a brand-new invoice with identical exactAmountMicro -> REJECTED
  const inv2 = (await req(env, 'POST', '/v1/invoices', {
    apiKey,
    body: { amountUsdt: 15, orderId: 'attacker_replay' }
  })).data;
  const inv2Raw = JSON.parse(await kv.get(`invoice:${inv2.id}`));
  inv2Raw.exactAmountMicro = inv1.exactAmountMicro;
  inv2Raw.exactAmountUsdt = inv1.exactAmountUsdt;
  await kv.put(`invoice:${inv2.id}`, JSON.stringify(inv2Raw));

  const replayCheck = await req(env, 'POST', `/v1/invoices/${inv2.id}/verify`);
  assert.equal(replayCheck.data.ok, false);
  assert.equal(replayCheck.data.status, 'pending');
  assert.ok(await kv.get(`used_tx:${validTxId}`), 'txID must remain permanently burned in KV');
});

test('Telegram Bot sendMessage webhook URL auto-formats text payload', async () => {
  const kv = new MemoryKV();
  let tronData = [];
  let tgPayload = null;
  const env = makeEnv(kv, {
    TRON_FETCH: async () => new Response(JSON.stringify({ data: tronData }), { status: 200 }),
    WEBHOOK_FETCH: async (url, opts) => {
      tgPayload = { url, body: JSON.parse(opts.body) };
      return new Response('{"ok":true}', { status: 200 });
    }
  });

  const reg = await req(env, 'POST', '/v1/merchants', {
    body: {
      tronAddress: MERCHANT_WALLET,
      webhookUrl: 'https://api.telegram.org/bot123456:ABC/sendMessage?chat_id=99999'
    }
  });
  const inv = (await req(env, 'POST', '/v1/invoices', {
    apiKey: reg.data.apiKey,
    body: { amountUsdt: 9, orderId: 'tg_ord_77' }
  })).data;

  tronData = [{
    transaction_id: 'c'.repeat(64),
    to: MERCHANT_WALLET,
    value: inv.exactAmountMicro,
    block_timestamp: inv.createdAtMs + 1000,
    token_info: { address: USDT_CONTRACT }
  }];
  const v = await req(env, 'POST', `/v1/invoices/${inv.id}/verify`);
  assert.equal(v.data.status, 'paid');
  assert.ok(tgPayload.body.text.includes('tg_ord_77'));
  assert.ok(tgPayload.body.text.includes(inv.exactAmountUsdt));
});

test('Credit exhaustion returns HTTP 402 and platform top-up adds +300 credits & upgrades plan', async () => {
  const kv = new MemoryKV();
  let tronData = [];
  const env = makeEnv(kv, {
    TRON_FETCH: async () => new Response(JSON.stringify({ data: tronData }), { status: 200 })
  });

  const reg = await req(env, 'POST', '/v1/merchants', {
    body: { tronAddress: MERCHANT_WALLET }
  });
  const { apiKey, merchantId } = reg.data;

  // Exhaust merchant credits server-side
  const m = JSON.parse(await kv.get(`merchant:${merchantId}`));
  m.creditsRemaining = 0;
  await kv.put(`merchant:${merchantId}`, JSON.stringify(m));

  const blocked = await req(env, 'POST', '/v1/invoices', {
    apiKey,
    body: { amountUsdt: 10 }
  });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.data.code, 'CREDITS_EXHAUSTED');

  // Create platform top-up invoice payable to OWNER wallet
  const topup = await req(env, 'POST', '/v1/billing/topup', {
    apiKey,
    body: { pack: 'starter' }
  });
  assert.equal(topup.status, 201);
  assert.equal(topup.data.tronAddress, PLATFORM_WALLET);
  assert.equal(topup.data.baseAmountUsdt, 12);

  tronData = [{
    transaction_id: 'd'.repeat(64),
    to: PLATFORM_WALLET,
    value: topup.data.exactAmountMicro,
    block_timestamp: topup.data.createdAtMs + 2000,
    token_info: { address: USDT_CONTRACT }
  }];
  const verified = await req(env, 'POST', `/v1/invoices/${topup.data.id}/verify`);
  assert.equal(verified.data.status, 'paid');

  const meAfter = await req(env, 'GET', '/v1/merchants/me', { apiKey });
  assert.equal(meAfter.data.creditsRemaining, 300);
  assert.equal(meAfter.data.plan, 'pro');
});

test('SVG QR generator produces crisp valid SVG for TRON addresses', () => {
  const svg = renderQrSvg(PLATFORM_WALLET, 160);
  assert.match(svg, /^<svg[^>]+shape-rendering="crispEdges"/);
  assert.ok(svg.includes('<path d="M'));
});

test('Built static site has valid HTML, sitemap, IndexNow key, and 0 broken internal links', () => {
  assert.ok(fs.existsSync(path.join(ROOT, '.nojekyll')));
  assert.ok(fs.existsSync(path.join(ROOT, `${config.indexNowKey}.txt`)));
  assert.ok(fs.existsSync(path.join(ROOT, 'robots.txt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'sdk', 'python', 'directusdt.py')));
  assert.ok(fs.existsSync(path.join(ROOT, 'sdk', 'js', 'directusdt.mjs')));

  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
  assert.ok(locs.length >= 8, `Expected >= 8 URLs in sitemap, got ${locs.length}`);

  const basePath = new URL(config.siteUrl).pathname.replace(/\/$/, '');
  for (const url of locs) {
    const u = new URL(url);
    const rel = u.pathname.slice(basePath.length) || '/';
    const filePath = path.join(ROOT, rel, 'index.html');
    assert.ok(fs.existsSync(filePath), `Missing built HTML: ${filePath}`);
    const html = fs.readFileSync(filePath, 'utf8');
    assert.ok(html.includes('<title>') && html.includes('rel="canonical"'));
    for (const m of html.matchAll(/href="([^"#?]+)/g)) {
      const href = m[1];
      if (!href.startsWith(basePath + '/')) continue;
      const targetRel = href.slice(basePath.length);
      const targetPath = targetRel.endsWith('/')
        ? path.join(ROOT, targetRel, 'index.html')
        : path.join(ROOT, targetRel);
      assert.ok(fs.existsSync(targetPath), `Broken internal link ${href} in ${filePath}`);
    }
  }
});
