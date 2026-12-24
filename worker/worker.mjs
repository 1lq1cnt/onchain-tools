// DirectUSDT — Self-contained Cloudflare Worker (zero imports, WebCrypto + KV only)
// Enforces server-side API keys, invoice credit limits, micro-amount locks, and permanent txID burning.

const DEFAULT_PLATFORM_WALLET = 'TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wu';
const DEFAULT_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const DEFAULT_SITE_URL = 'https://1lq1cnt.github.io/onchain-tools';
const INVOICE_TTL_SEC = 1800; // 30 min
const INVOICE_RECORD_TTL_SEC = 2592000; // 30 days
const TIMESTAMP_SKEW_MS = 15000; // reject transactions older than invoice creation - 15s

const PLANS = {
  starter: { id: 'starter', name: 'Starter 300', priceUsdt: 12, credits: 300 },
  growth: { id: 'growth', name: 'Growth 1500', priceUsdt: 39, credits: 1500 }
};

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const textEncoder = new TextEncoder();

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

export function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function hexToBytes(hex) {
  const clean = String(hex || '').replace(/^0x/i, '').toLowerCase();
  const padded = clean.length % 2 === 0 ? clean : '0' + clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomHex(byteLength = 16) {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function sha256Bytes(data) {
  const input = typeof data === 'string' ? textEncoder.encode(data) : data;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', input);
  return new Uint8Array(digest);
}

export async function sha256Hex(str) {
  return bytesToHex(await sha256Bytes(str));
}

export async function hmacSha256Hex(secretStr, payloadStr) {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secretStr),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadStr));
  return bytesToHex(new Uint8Array(sig));
}

function decodeBase58(str) {
  if (typeof str !== 'string' || !str.length) throw new Error('Empty Base58 string');
  let num = 0n;
  for (let i = 0; i < str.length; i++) {
    const idx = BASE58_ALPHABET.indexOf(str[i]);
    if (idx < 0) throw new Error(`Invalid Base58 character "${str[i]}"`);
    num = num * 58n + BigInt(idx);
  }
  let hex = num === 0n ? '' : num.toString(16);
  if (hex.length % 2 !== 0) hex = '0' + hex;
  const raw = hex ? hexToBytes(hex) : new Uint8Array(0);
  let leadingZeros = 0;
  for (let i = 0; i < str.length && str[i] === '1'; i++) leadingZeros++;
  const out = new Uint8Array(leadingZeros + raw.length);
  out.set(raw, leadingZeros);
  return out;
}

export async function decodeTronAddress(address) {
  if (typeof address !== 'string' || address.length < 30 || address.length > 40 || address[0] !== 'T') {
    throw new Error('Invalid TRON address format (must start with T)');
  }
  const buf = decodeBase58(address);
  if (buf.length !== 25 || buf[0] !== 0x41) {
    throw new Error('Invalid TRON address payload');
  }
  const payload = buf.subarray(0, 21);
  const checksum = buf.subarray(21, 25);
  const h1 = await sha256Bytes(payload);
  const h2 = await sha256Bytes(h1);
  for (let i = 0; i < 4; i++) {
    if (checksum[i] !== h2[i]) throw new Error('TRON Base58Check checksum mismatch');
  }
  const hex41 = bytesToHex(payload);
  return { base58: address, hex41, hex20: hex41.slice(2) };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function isValidHttpsUrl(url) {
  if (!url) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function getAuthenticatedMerchant(request, kv) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(du_live_[0-9a-f]{20,64})$/i);
  if (!match) return null;
  const keyHash = await sha256Hex(match[1]);
  const merchantId = await kv.get(`apikey:${keyHash}`);
  if (!merchantId) return null;
  const raw = await kv.get(`merchant:${merchantId}`);
  return raw ? JSON.parse(raw) : null;
}

function publicInvoiceView(inv, siteUrl) {
  const now = Date.now();
  const effectiveStatus = inv.status === 'pending' && now > inv.expiresAtMs ? 'expired' : inv.status;
  return {
    id: inv.id,
    type: inv.type,
    brandName: inv.brandName,
    showBranding: inv.showBranding,
    network: 'TRON (TRC-20)',
    token: 'USDT',
    tronAddress: inv.tronAddress,
    baseAmountUsdt: inv.baseAmountUsdt,
    exactAmountUsdt: inv.exactAmountUsdt,
    exactAmountMicro: inv.exactAmountMicro,
    orderId: inv.orderId,
    title: inv.title,
    returnUrl: inv.returnUrl,
    status: effectiveStatus,
    createdAtMs: inv.createdAtMs,
    expiresAtMs: inv.expiresAtMs,
    txId: inv.txId,
    paidAtMs: inv.paidAtMs,
    checkoutUrl: `${siteUrl}/pay/?id=${inv.id}`
  };
}

function summarizeInvoice(inv) {
  return {
    id: inv.id,
    type: inv.type,
    orderId: inv.orderId,
    title: inv.title,
    exactAmountUsdt: inv.exactAmountUsdt,
    status: inv.status,
    txId: inv.txId,
    createdAtMs: inv.createdAtMs,
    paidAtMs: inv.paidAtMs
  };
}

function updateMerchantRecent(merchant, inv) {
  const list = Array.isArray(merchant.recentInvoices) ? merchant.recentInvoices : [];
  const summary = summarizeInvoice(inv);
  const idx = list.findIndex((i) => i.id === inv.id);
  if (idx >= 0) list[idx] = summary;
  else list.unshift(summary);
  merchant.recentInvoices = list.slice(0, 25);
}

async function allocateUniqueExactMicro(kv, tronAddress, baseAmountUsdt) {
  const baseMicro = BigInt(Math.round(Number(baseAmountUsdt) * 1_000_000));
  const randBuf = new Uint32Array(1);
  for (let attempt = 0; attempt < 30; attempt++) {
    globalThis.crypto.getRandomValues(randBuf);
    const offsetUnits = (randBuf[0] % 899) + 1; // 0.0001 .. 0.0899 USDT
    const exactMicro = baseMicro + BigInt(offsetUnits) * 100n;
    const lockKey = `lock:${tronAddress}:${exactMicro.toString()}`;
    const existing = await kv.get(lockKey);
    if (!existing) {
      return { exactMicro: exactMicro.toString(), lockKey };
    }
  }
  return null;
}

async function dispatchWebhook(merchant, invoice, matchedTxId, webhookFetch) {
  if (!merchant.webhookUrl || !isValidHttpsUrl(merchant.webhookUrl)) {
    return { delivered: false, reason: 'no_webhook_url' };
  }
  const ts = Math.floor(Date.now() / 1000);
  const isTelegram = /^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage/i.test(merchant.webhookUrl);

  let bodyStr;
  const headers = { 'Content-Type': 'application/json' };
  if (isTelegram) {
    const label = invoice.orderId || invoice.id;
    const text = `Paid: ${invoice.exactAmountUsdt} USDT (TRC-20)\nOrder: ${label}\nTX: ${matchedTxId}`;
    bodyStr = JSON.stringify({ text });
  } else {
    bodyStr = JSON.stringify({
      event: 'invoice.paid',
      invoiceId: invoice.id,
      orderId: invoice.orderId,
      baseAmountUsdt: invoice.baseAmountUsdt,
      exactAmountUsdt: invoice.exactAmountUsdt,
      txId: matchedTxId,
      paidAtMs: invoice.paidAtMs
    });
    const sig = await hmacSha256Hex(merchant.webhookSecret, `${ts}.${bodyStr}`);
    headers['X-DirectUSDT-Signature'] = `t=${ts},v1=${sig}`;
  }

  try {
    const res = await webhookFetch(merchant.webhookUrl, {
      method: 'POST',
      headers,
      body: bodyStr
    });
    return { delivered: res.ok, status: res.status };
  } catch (err) {
    return { delivered: false, reason: err.message };
  }
}

export async function handleRequest(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const kv = env.PAY_KV;
  if (!kv) {
    return jsonResponse({ error: 'PAY_KV binding is not configured' }, 500);
  }

  const platformWallet = env.PLATFORM_WALLET || DEFAULT_PLATFORM_WALLET;
  const usdtContract = env.USDT_CONTRACT || DEFAULT_USDT_CONTRACT;
  const siteUrl = (env.SITE_URL || DEFAULT_SITE_URL).replace(/\/$/, '');
  const tronFetch = env.TRON_FETCH || globalThis.fetch.bind(globalThis);
  const webhookFetch = env.WEBHOOK_FETCH || globalThis.fetch.bind(globalThis);

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  // 1. Health
  if (request.method === 'GET' && path === '/v1/health') {
    return jsonResponse({
      ok: true,
      service: 'DirectUSDT',
      network: 'TRON (TRC-20)',
      platformWallet
    });
  }

  // 2. Register Merchant (POST /v1/merchants)
  if (request.method === 'POST' && path === '/v1/merchants') {
    const body = await readJsonBody(request);
    if (!body || !body.tronAddress) {
      return jsonResponse({ error: 'tronAddress is required' }, 400);
    }
    let decoded;
    try {
      decoded = await decodeTronAddress(String(body.tronAddress).trim());
    } catch (err) {
      return jsonResponse({ error: err.message }, 400);
    }

    const webhookUrl = String(body.webhookUrl || '').trim();
    if (webhookUrl && !isValidHttpsUrl(webhookUrl)) {
      return jsonResponse({ error: 'webhookUrl must use https://' }, 400);
    }

    // Per-IP hourly rate limit (max 10 registrations/hr)
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const hourBucket = Math.floor(Date.now() / 3600_000);
    const rlKey = `rl:reg:${ip}:${hourBucket}`;
    const currentCount = parseInt((await kv.get(rlKey)) || '0', 10);
    if (currentCount >= 10) {
      return jsonResponse({ error: 'Rate limit exceeded. Try again next hour.' }, 429);
    }
    await kv.put(rlKey, String(currentCount + 1), { expirationTtl: 3600 });

    const merchantId = 'm_' + randomHex(8);
    const apiKey = 'du_live_' + randomHex(20);
    const webhookSecret = 'whsec_' + randomHex(16);
    const keyHash = await sha256Hex(apiKey);
    const brandName = String(body.brandName || '').trim().slice(0, 80) || 'Merchant';

    const merchant = {
      merchantId,
      tronAddress: decoded.base58,
      webhookUrl,
      webhookSecret,
      brandName,
      creditsRemaining: 10,
      totalPaidInvoices: 0,
      plan: 'free',
      recentInvoices: [],
      createdAt: new Date().toISOString()
    };

    await kv.put(`apikey:${keyHash}`, merchantId);
    await kv.put(`merchant:${merchantId}`, JSON.stringify(merchant));

    return jsonResponse({
      merchantId,
      apiKey,
      webhookSecret,
      tronAddress: merchant.tronAddress,
      webhookUrl: merchant.webhookUrl,
      brandName: merchant.brandName,
      creditsRemaining: merchant.creditsRemaining,
      plan: merchant.plan
    }, 201);
  }

  // 3. Merchant Profile (GET / PATCH /v1/merchants/me)
  if (path === '/v1/merchants/me' && (request.method === 'GET' || request.method === 'PATCH')) {
    const merchant = await getAuthenticatedMerchant(request, kv);
    if (!merchant) return jsonResponse({ error: 'Invalid or missing Bearer API key' }, 401);

    if (request.method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'Invalid JSON body' }, 400);
      if (body.webhookUrl !== undefined) {
        const nextUrl = String(body.webhookUrl || '').trim();
        if (nextUrl && !isValidHttpsUrl(nextUrl)) {
          return jsonResponse({ error: 'webhookUrl must use https://' }, 400);
        }
        merchant.webhookUrl = nextUrl;
      }
      if (body.brandName !== undefined) {
        merchant.brandName = String(body.brandName || '').trim().slice(0, 80) || 'Merchant';
      }
      await kv.put(`merchant:${merchant.merchantId}`, JSON.stringify(merchant));
    }

    return jsonResponse({
      merchantId: merchant.merchantId,
      tronAddress: merchant.tronAddress,
      webhookUrl: merchant.webhookUrl,
      webhookSecret: merchant.webhookSecret,
      brandName: merchant.brandName,
      creditsRemaining: merchant.creditsRemaining,
      totalPaidInvoices: merchant.totalPaidInvoices,
      plan: merchant.plan,
      recentInvoices: merchant.recentInvoices || [],
      createdAt: merchant.createdAt
    });
  }

  // 4. Create Merchant Invoice (POST /v1/invoices)
  if (request.method === 'POST' && path === '/v1/invoices') {
    const merchant = await getAuthenticatedMerchant(request, kv);
    if (!merchant) return jsonResponse({ error: 'Invalid or missing Bearer API key' }, 401);

    if ((merchant.creditsRemaining || 0) <= 0) {
      return jsonResponse({
        error: 'Insufficient invoice credits. Top up +300 credits for 12 USDT.',
        code: 'CREDITS_EXHAUSTED'
      }, 402);
    }

    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON body' }, 400);
    const amountUsdt = Number(body.amountUsdt);
    if (!Number.isFinite(amountUsdt) || amountUsdt < 0.5 || amountUsdt > 50000) {
      return jsonResponse({ error: 'amountUsdt must be between 0.5 and 50000' }, 400);
    }
    const returnUrl = String(body.returnUrl || '').trim().slice(0, 500);
    if (returnUrl && !isValidHttpsUrl(returnUrl)) {
      return jsonResponse({ error: 'returnUrl must use https://' }, 400);
    }

    const alloc = await allocateUniqueExactMicro(kv, merchant.tronAddress, amountUsdt);
    if (!alloc) {
      return jsonResponse({ error: 'Too many simultaneous pending invoices at this exact amount. Retry shortly.' }, 409);
    }

    const now = Date.now();
    const invoiceId = 'inv_' + randomHex(8);
    const invoice = {
      id: invoiceId,
      type: 'merchant',
      merchantId: merchant.merchantId,
      tronAddress: merchant.tronAddress,
      brandName: merchant.brandName || 'Merchant',
      showBranding: merchant.plan === 'free',
      baseAmountUsdt: Number(amountUsdt.toFixed(2)),
      exactAmountMicro: alloc.exactMicro,
      exactAmountUsdt: (Number(alloc.exactMicro) / 1_000_000).toFixed(4),
      orderId: String(body.orderId || '').slice(0, 128),
      title: String(body.title || 'Order Payment').slice(0, 140),
      returnUrl,
      status: 'pending',
      createdAtMs: now,
      expiresAtMs: now + INVOICE_TTL_SEC * 1000,
      txId: null,
      paidAtMs: null
    };

    await kv.put(alloc.lockKey, invoiceId, { expirationTtl: INVOICE_TTL_SEC });
    await kv.put(`invoice:${invoiceId}`, JSON.stringify(invoice), { expirationTtl: INVOICE_RECORD_TTL_SEC });
    updateMerchantRecent(merchant, invoice);
    await kv.put(`merchant:${merchant.merchantId}`, JSON.stringify(merchant));

    return jsonResponse(publicInvoiceView(invoice, siteUrl), 201);
  }

  // 5. Platform Credit Top-Up Invoice (POST /v1/billing/topup)
  if (request.method === 'POST' && path === '/v1/billing/topup') {
    const merchant = await getAuthenticatedMerchant(request, kv);
    if (!merchant) return jsonResponse({ error: 'Invalid or missing Bearer API key' }, 401);

    const body = await readJsonBody(request);
    const packKey = body?.pack === 'growth' ? 'growth' : 'starter';
    const plan = PLANS[packKey];

    const alloc = await allocateUniqueExactMicro(kv, platformWallet, plan.priceUsdt);
    if (!alloc) {
      return jsonResponse({ error: 'Could not allocate unique payment amount. Retry in a minute.' }, 409);
    }

    const now = Date.now();
    const invoiceId = 'inv_' + randomHex(8);
    const invoice = {
      id: invoiceId,
      type: 'platform_topup',
      merchantId: merchant.merchantId,
      creditsToAdd: plan.credits,
      tronAddress: platformWallet,
      brandName: 'DirectUSDT Billing',
      showBranding: false,
      baseAmountUsdt: plan.priceUsdt,
      exactAmountMicro: alloc.exactMicro,
      exactAmountUsdt: (Number(alloc.exactMicro) / 1_000_000).toFixed(4),
      orderId: `topup_${packKey}_${merchant.merchantId}`,
      title: `DirectUSDT ${plan.credits.toLocaleString('en-US')} Invoice Credits`,
      returnUrl: `${siteUrl}/dashboard/`,
      status: 'pending',
      createdAtMs: now,
      expiresAtMs: now + INVOICE_TTL_SEC * 1000,
      txId: null,
      paidAtMs: null
    };

    await kv.put(alloc.lockKey, invoiceId, { expirationTtl: INVOICE_TTL_SEC });
    await kv.put(`invoice:${invoiceId}`, JSON.stringify(invoice), { expirationTtl: INVOICE_RECORD_TTL_SEC });
    updateMerchantRecent(merchant, invoice);
    await kv.put(`merchant:${merchant.merchantId}`, JSON.stringify(merchant));

    return jsonResponse(publicInvoiceView(invoice, siteUrl), 201);
  }

  // 6. Get Public Invoice (GET /v1/invoices/:id)
  const getInvMatch = path.match(/^\/v1\/invoices\/(inv_[0-9a-f]{12,32})$/i);
  if (request.method === 'GET' && getInvMatch) {
    const raw = await kv.get(`invoice:${getInvMatch[1]}`);
    if (!raw) return jsonResponse({ error: 'Invoice not found' }, 404);
    return jsonResponse(publicInvoiceView(JSON.parse(raw), siteUrl));
  }

  // 7. Verify Invoice Payment On-Chain (POST /v1/invoices/:id/verify)
  const verifyMatch = path.match(/^\/v1\/invoices\/(inv_[0-9a-f]{12,32})\/verify$/i);
  if (request.method === 'POST' && verifyMatch) {
    const invoiceId = verifyMatch[1];
    const rawInv = await kv.get(`invoice:${invoiceId}`);
    if (!rawInv) return jsonResponse({ error: 'Invoice not found' }, 404);
    const invoice = JSON.parse(rawInv);

    if (invoice.status === 'paid') {
      return jsonResponse({
        ok: true,
        status: 'paid',
        txId: invoice.txId,
        paidAtMs: invoice.paidAtMs,
        exactAmountUsdt: invoice.exactAmountUsdt
      });
    }

    const now = Date.now();
    if (now > invoice.expiresAtMs + 300_000) {
      invoice.status = 'expired';
      await kv.put(`invoice:${invoiceId}`, JSON.stringify(invoice), { expirationTtl: INVOICE_RECORD_TTL_SEC });
      return jsonResponse({ ok: false, status: 'expired' });
    }

    const minTs = invoice.createdAtMs - TIMESTAMP_SKEW_MS;
    const tronUrl = `https://api.trongrid.io/v1/accounts/${invoice.tronAddress}/transactions/trc20?only_confirmed=true&contract_address=${usdtContract}&min_timestamp=${minTs}&limit=50`;

    let txs = [];
    try {
      const res = await tronFetch(tronUrl, { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        return jsonResponse({ ok: false, status: 'pending', warning: `TronGrid HTTP ${res.status}` });
      }
      const data = await res.json();
      txs = Array.isArray(data?.data) ? data.data : [];
    } catch (err) {
      return jsonResponse({ ok: false, status: 'pending', warning: err.message });
    }

    let matchedTx = null;
    for (const tx of txs) {
      const txId = tx?.transaction_id;
      if (!txId) continue;
      if (tx.to !== invoice.tronAddress) continue;
      if (tx.token_info?.address && tx.token_info.address !== usdtContract) continue;
      if (String(tx.value) !== String(invoice.exactAmountMicro)) continue;
      if (Number(tx.block_timestamp) < minTs) continue;
      // Permanent burn check — historical or reused txIDs are ALWAYS rejected
      const alreadyUsed = await kv.get(`used_tx:${txId}`);
      if (alreadyUsed) continue;
      matchedTx = tx;
      break;
    }

    if (!matchedTx) {
      return jsonResponse({ ok: false, status: 'pending' });
    }

    const matchedTxId = matchedTx.transaction_id;
    // 1. Permanently burn txID (no expirationTtl)
    await kv.put(`used_tx:${matchedTxId}`, JSON.stringify({ invoiceId, burnedAt: now }));
    // 2. Release unique micro-amount lock
    await kv.delete(`lock:${invoice.tronAddress}:${invoice.exactAmountMicro}`);
    // 3. Mark invoice paid
    invoice.status = 'paid';
    invoice.txId = matchedTxId;
    invoice.paidAtMs = now;
    await kv.put(`invoice:${invoiceId}`, JSON.stringify(invoice), { expirationTtl: INVOICE_RECORD_TTL_SEC });

    // 4. Credit/debit merchant & dispatch webhook
    const rawMerchant = await kv.get(`merchant:${invoice.merchantId}`);
    let webhookResult = null;
    if (rawMerchant) {
      const merchant = JSON.parse(rawMerchant);
      if (invoice.type === 'platform_topup') {
        merchant.creditsRemaining = (merchant.creditsRemaining || 0) + (invoice.creditsToAdd || 300);
        merchant.plan = 'pro';
        const rawSales = await kv.get('platform:sales');
        const sales = rawSales ? JSON.parse(rawSales) : [];
        sales.unshift({
          invoiceId,
          merchantId: merchant.merchantId,
          amountUsdt: invoice.exactAmountUsdt,
          credits: invoice.creditsToAdd,
          txId: matchedTxId,
          paidAtMs: now
        });
        await kv.put('platform:sales', JSON.stringify(sales.slice(0, 200)));
      } else {
        merchant.creditsRemaining = Math.max(0, (merchant.creditsRemaining || 0) - 1);
        merchant.totalPaidInvoices = (merchant.totalPaidInvoices || 0) + 1;
        const doHook = dispatchWebhook(merchant, invoice, matchedTxId, webhookFetch);
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(doHook);
        } else {
          webhookResult = await doHook;
        }
      }
      updateMerchantRecent(merchant, invoice);
      await kv.put(`merchant:${merchant.merchantId}`, JSON.stringify(merchant));
    }

    return jsonResponse({
      ok: true,
      status: 'paid',
      txId: matchedTxId,
      paidAtMs: now,
      exactAmountUsdt: invoice.exactAmountUsdt,
      webhook: webhookResult
    });
  }

  return jsonResponse({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  }
};
