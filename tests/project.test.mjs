import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodeTronAddress,
  deriveOrderAmount,
  verifyTrc20Receipt,
  TRANSFER_EVENT_TOPIC
} from '../src/tron.mjs';
import {
  calcFundingArbitrage,
  calcGridBot,
  normalizeTradeCsv
} from '../src/calculators.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));

test('config wallet and official USDT TRC-20 contract pass Base58Check', () => {
  assert.equal(config.payment.tronAddress, 'TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wu');
  assert.equal(config.payment.usdtContract, 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');

  const owner = decodeTronAddress(config.payment.tronAddress);
  const usdt = decodeTronAddress(config.payment.usdtContract);
  assert.equal(owner.hex41.length, 42);
  assert.equal(usdt.hex20, 'a614f803b6fd780986a42c78ec9c7f77e6ded13c');
  assert.throws(() => decodeTronAddress('TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wv'), /checksum mismatch/);
});

test('PBKDF2 order derivation matches WebCrypto subtle bit-for-bit', async () => {
  const secretHex = '0123456789abcdef0123456789abcdef';
  const nodeOrder = deriveOrderAmount(
    secretHex,
    config.proPriceUsd,
    config.payment.pbkdf2Salt,
    config.payment.pbkdf2Iterations
  );

  const rawBytes = Uint8Array.from(Buffer.from(secretHex, 'hex'));
  const keyMat = await globalThis.crypto.subtle.importKey('raw', rawBytes, { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(config.payment.pbkdf2Salt),
      iterations: config.payment.pbkdf2Iterations,
      hash: 'SHA-256'
    },
    keyMat,
    256
  );
  const tag = (new DataView(bits).getUint32(0, false) % 8999) + 1001;
  assert.equal(tag, nodeOrder.tag);
  assert.match(nodeOrder.formatted, /^9\.\d{4}$/);
});

test('verifyTrc20Receipt accepts valid USDT transfer and rejects spoofing/replays', () => {
  const secretHex = 'abcdef0123456789abcdef0123456789';
  const otherSecret = '9999990123456789abcdef0123456789';
  const owner = decodeTronAddress(config.payment.tronAddress);
  const usdt = decodeTronAddress(config.payment.usdtContract);
  const order = deriveOrderAmount(secretHex, config.proPriceUsd);

  const validTx = {
    id: 'a'.repeat(64),
    blockNumber: 68123456,
    receipt: { result: 'SUCCESS' },
    log: [
      {
        address: usdt.hex20,
        topics: [
          TRANSFER_EVENT_TOPIC,
          '000000000000000000000000' + '1'.repeat(40),
          '000000000000000000000000' + owner.hex20
        ],
        data: BigInt(order.micro).toString(16).padStart(64, '0')
      }
    ]
  };

  const okRes = verifyTrc20Receipt({
    txInfo: validTx,
    secretHex,
    expectedToAddress: config.payment.tronAddress,
    usdtContract: config.payment.usdtContract,
    basePriceUsd: config.proPriceUsd
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.amountFormatted, order.formatted);

  // Reject replay with wrong secret
  const replayRes = verifyTrc20Receipt({
    txInfo: validTx,
    secretHex: otherSecret,
    expectedToAddress: config.payment.tronAddress,
    usdtContract: config.payment.usdtContract,
    basePriceUsd: config.proPriceUsd
  });
  assert.equal(replayRes.ok, false);

  // Reject fake token contract
  const fakeTokenTx = structuredClone(validTx);
  fakeTokenTx.log[0].address = '2'.repeat(40);
  const fakeRes = verifyTrc20Receipt({
    txInfo: fakeTokenTx,
    secretHex,
    expectedToAddress: config.payment.tronAddress,
    usdtContract: config.payment.usdtContract,
    basePriceUsd: config.proPriceUsd
  });
  assert.equal(fakeRes.ok, false);

  // Reject reverted transaction
  const failedTx = structuredClone(validTx);
  failedTx.receipt.result = 'OUT_OF_ENERGY';
  const failRes = verifyTrc20Receipt({
    txInfo: failedTx,
    secretHex,
    expectedToAddress: config.payment.tronAddress,
    usdtContract: config.payment.usdtContract,
    basePriceUsd: config.proPriceUsd
  });
  assert.equal(failRes.ok, false);
});

test('calculators and Pro CSV normalizer compute accurate figures', () => {
  const fa = calcFundingArbitrage({
    capitalUsd: 1000,
    rateShort8hPct: 0.05,
    rateLong8hPct: 0.01,
    entryExitFeePct: 0.12
  });
  assert.equal(fa.netSpread8hPct, 0.04);
  assert.equal(fa.dailyUsd, 1.2);
  assert.equal(fa.breakevenHours, 24);

  const gb = calcGridBot({
    lowerPrice: 90,
    upperPrice: 110,
    grids: 20,
    investmentUsd: 1000,
    makerFeePct: 0.02,
    leverage: 2
  });
  assert.equal(gb.stepUsd, 1);
  assert.equal(gb.netGridPct, 0.96);
  assert.equal(gb.profitable, true);

  const csvOut = normalizeTradeCsv([
    'Time,Symbol,Side,ExecPrice,ExecQty,ExecFee,ClosedPnl',
    '2026-12-24 01:00:00,BTCUSDT,Buy,95000,0.1,1.9,0',
    '2026-12-24 02:00:00,BTCUSDT,Sell,96000,0.1,1.92,100'
  ].join('\n'));
  assert.equal(csvOut.summary.tradesCount, 2);
  assert.equal(csvOut.summary.totalFeesUsd, 3.82);
  assert.equal(csvOut.summary.totalNetPnlUsd, 96.18);
});

test('built docs/ directory contains valid HTML, sitemap, IndexNow key, and 0 broken internal links', () => {
  assert.ok(fs.existsSync(path.join(DOCS, '.nojekyll')));
  assert.ok(fs.existsSync(path.join(DOCS, `${config.indexNowKey}.txt`)));
  assert.ok(fs.existsSync(path.join(DOCS, 'robots.txt')));

  const sitemap = fs.readFileSync(path.join(DOCS, 'sitemap.xml'), 'utf8');
  const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
  assert.ok(locs.length >= 55, `Expected >= 55 pages in sitemap, got ${locs.length}`);

  const basePath = new URL(config.siteUrl).pathname.replace(/\/$/, '');

  for (const url of locs) {
    const u = new URL(url);
    const rel = u.pathname.slice(basePath.length) || '/';
    const filePath = path.join(DOCS, rel, 'index.html');
    assert.ok(fs.existsSync(filePath), `Missing built HTML for ${url} -> ${filePath}`);
    const html = fs.readFileSync(filePath, 'utf8');
    assert.ok(html.includes(config.payment.tronAddress), `Owner wallet missing in ${filePath}`);
    assert.ok(html.includes('<title>') && html.includes('rel="canonical"'), `SEO tags missing in ${filePath}`);

    for (const m of html.matchAll(/href="([^"#?]+)/g)) {
      const href = m[1];
      if (!href.startsWith(basePath + '/')) continue;
      const targetRel = href.slice(basePath.length);
      const targetPath = targetRel.endsWith('/')
        ? path.join(DOCS, targetRel, 'index.html')
        : path.join(DOCS, targetRel);
      assert.ok(fs.existsSync(targetPath), `Broken internal link ${href} in ${filePath}`);
    }
  }
});
