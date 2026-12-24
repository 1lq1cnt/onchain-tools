(function () {
  const CFG = window.OCT_CONFIG || {};
  const TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const LS_SECRET = 'oct_pro_secret_v1';
  const LS_LICENSE = 'oct_pro_license_v1';

  function $(id) { return document.getElementById(id); }

  // 1. Funding Arbitrage Calculator
  function bindFundingCalc() {
    const capEl = $('fa-cap');
    if (!capEl) return;
    const shortEl = $('fa-short');
    const longEl = $('fa-long');
    const feeEl = $('fa-fee');

    function update() {
      const cap = Math.max(0, parseFloat(capEl.value) || 0);
      const sRate = parseFloat(shortEl.value) || 0;
      const lRate = parseFloat(longEl.value) || 0;
      const feePct = Math.max(0, parseFloat(feeEl.value) || 0);

      const spread8h = sRate - lRate;
      const dailyPct = spread8h * 3;
      const apr = dailyPct * 365;
      const dailyUsd = (cap * dailyPct) / 100;
      const monthlyUsd = dailyUsd * 30;
      const feeUsd = (cap * feePct) / 100;
      const breakevenH = dailyUsd > 0 ? (feeUsd / (dailyUsd / 24)) : Infinity;

      $('fa-out-spread').textContent = (spread8h >= 0 ? '+' : '') + spread8h.toFixed(4) + '%';
      $('fa-out-apr').textContent = apr.toFixed(2) + '%';
      $('fa-out-apr').className = 'stat-val ' + (apr > 0 ? 'pos' : 'neg');
      $('fa-out-daily').textContent = '$' + dailyUsd.toFixed(2);
      $('fa-out-monthly').textContent = '$' + monthlyUsd.toFixed(2);
      $('fa-out-breakeven').textContent = Number.isFinite(breakevenH) ? breakevenH.toFixed(1) + 'h' : 'N/A';
    }
    [capEl, shortEl, longEl, feeEl].forEach((el) => el && el.addEventListener('input', update));
    update();
  }

  // 2. Grid Bot Calculator
  function bindGridCalc() {
    const lowEl = $('gb-low');
    if (!lowEl) return;
    const highEl = $('gb-high');
    const gridsEl = $('gb-grids');
    const invEl = $('gb-inv');
    const feeEl = $('gb-fee');
    const levEl = $('gb-lev');

    function update() {
      const low = parseFloat(lowEl.value) || 0;
      const high = parseFloat(highEl.value) || 0;
      const grids = Math.max(2, Math.min(500, parseInt(gridsEl.value, 10) || 2));
      const inv = Math.max(0, parseFloat(invEl.value) || 0);
      const fee = Math.max(0, parseFloat(feeEl.value) || 0);
      const lev = Math.max(1, Math.min(50, parseFloat(levEl.value) || 1));

      if (!(low > 0 && high > low)) {
        $('gb-out-netpct').textContent = 'Invalid range';
        return;
      }
      const step = (high - low) / grids;
      const mid = (high + low) / 2;
      const grossPct = (step / mid) * 100;
      const netPct = grossPct - fee * 2;
      const capPerGrid = (inv * lev) / grids;
      const netUsd = (capPerGrid * netPct) / 100;
      const liq = lev <= 1 ? 0 : Math.max(0, mid * (1 - 1 / lev + 0.005));

      $('gb-out-step').textContent = '$' + (step < 0.01 ? step.toFixed(6) : step.toFixed(3));
      $('gb-out-netpct').textContent = netPct.toFixed(3) + '%';
      $('gb-out-netpct').className = 'stat-val ' + (netPct > 0 ? 'pos' : 'neg');
      $('gb-out-profit').textContent = '$' + netUsd.toFixed(3);
      $('gb-out-liq').textContent = lev <= 1 ? 'Spot (None)' : '$' + (liq < 0.01 ? liq.toFixed(6) : liq.toFixed(2));
    }
    [lowEl, highEl, gridsEl, invEl, feeEl, levEl].forEach((el) => el && el.addEventListener('input', update));
    update();
  }

  // 3. USDT Fee Comparator
  function bindFeeCalc() {
    const amtEl = $('uf-amount');
    if (!amtEl) return;
    function update() {
      const amt = Math.max(1, parseFloat(amtEl.value) || 100);
      document.querySelectorAll('[data-fee-usd]').forEach((row) => {
        const fee = parseFloat(row.getAttribute('data-fee-usd')) || 0;
        const net = Math.max(0, amt - fee);
        const pct = (fee / amt) * 100;
        const netCell = row.querySelector('.uf-net');
        const pctCell = row.querySelector('.uf-pct');
        if (netCell) netCell.textContent = '$' + net.toFixed(2);
        if (pctCell) pctCell.textContent = pct.toFixed(3) + '%';
      });
    }
    amtEl.addEventListener('input', update);
    update();
  }

  // 4. PBKDF2 Deterministic Order Amount & USDT TRC-20 Verification
  function randomHex16() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function hexToBytes(hex) {
    const clean = hex.trim().toLowerCase();
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  async function deriveOrderAmountBrowser(secretHex) {
    const keyMat = await crypto.subtle.importKey(
      'raw',
      hexToBytes(secretHex),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: new TextEncoder().encode(CFG.pbkdf2Salt || 'onchain-tools-trc20-v1'),
        iterations: CFG.pbkdf2Iterations || 600000,
        hash: 'SHA-256'
      },
      keyMat,
      256
    );
    const view = new DataView(bits);
    const num = view.getUint32(0, false);
    const tag = (num % 8999) + 1001;
    const base = BigInt(CFG.proPriceUsd || 9);
    const micro = base * 1000000n + BigInt(tag) * 100n;
    return {
      tag,
      micro: micro.toString(),
      formatted: `${CFG.proPriceUsd || 9}.${String(tag).padStart(4, '0')}`
    };
  }

  async function verifyOnTronGrid(txId, secretHex) {
    const cleanTx = txId.trim().replace(/^0x/i, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(cleanTx)) {
      throw new Error('Invalid TRON txID: must be a 64-character hex transaction hash');
    }
    const expected = await deriveOrderAmountBrowser(secretHex);
    const res = await fetch('https://api.trongrid.io/wallet/gettransactioninfobyid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ value: cleanTx })
    });
    if (!res.ok) throw new Error('TronGrid RPC HTTP ' + res.status);
    const txInfo = await res.json();
    if (!txInfo || !txInfo.id) {
      throw new Error('Transaction not found or still confirming on TRON (wait ~15 seconds and retry)');
    }
    if (txInfo.receipt && txInfo.receipt.result && txInfo.receipt.result !== 'SUCCESS') {
      throw new Error('Transaction failed on-chain: ' + txInfo.receipt.result);
    }
    const logs = Array.isArray(txInfo.log) ? txInfo.log : [];
    for (const log of logs) {
      const logAddr = String(log.address || '').toLowerCase().replace(/^0x|^41/, '');
      if (logAddr !== CFG.usdtContractHex20) continue;
      const topics = (log.topics || []).map((t) => String(t).toLowerCase().replace(/^0x/, ''));
      if (topics[0] !== TRANSFER_TOPIC || topics.length < 3) continue;
      if (topics[2].slice(-40) !== CFG.tronAddressHex20) continue;
      const amountMicro = BigInt('0x' + (String(log.data || '0').replace(/^0x/, '') || '0'));
      if (amountMicro === BigInt(expected.micro)) {
        return { txId: cleanTx, amountFormatted: expected.formatted };
      }
    }
    throw new Error(`No USDT TRC-20 transfer of exact ${expected.formatted} USDT to ${CFG.tronAddress} found in this txID`);
  }

  function unlockProUI(licenseStr) {
    const lockedBox = $('pro-checkout-box');
    const unlockedBox = $('pro-unlocked-box');
    if (lockedBox) lockedBox.style.display = 'none';
    if (unlockedBox) unlockedBox.style.display = 'block';
    const keyOut = $('pro-license-display');
    if (keyOut) keyOut.value = licenseStr;
  }

  async function initCheckout() {
    const amtInput = $('pay-exact-amount');
    if (!amtInput || !CFG.tronAddress) return;

    let secret = localStorage.getItem(LS_SECRET);
    if (!secret || !/^[0-9a-f]{32}$/.test(secret)) {
      secret = randomHex16();
      localStorage.setItem(LS_SECRET, secret);
    }

    const order = await deriveOrderAmountBrowser(secret);
    amtInput.value = order.formatted;

    const savedLicense = localStorage.getItem(LS_LICENSE);
    if (savedLicense && savedLicense.startsWith('trc20:')) {
      unlockProUI(savedLicense);
    }

    document.querySelectorAll('[data-copy-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = $(btn.getAttribute('data-copy-target'));
        if (!target) return;
        navigator.clipboard.writeText(target.value);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = orig; }, 1400);
      });
    });

    const verifyBtn = $('btn-verify-tx');
    const statusEl = $('pay-status');
    if (verifyBtn) {
      verifyBtn.addEventListener('click', async () => {
        const rawInput = ($('pay-tx-input')?.value || '').trim();
        if (!rawInput) {
          statusEl.textContent = 'Paste your 64-char TRON txID or backup key (trc20:txID:secret).';
          statusEl.className = 'alert warn';
          return;
        }
        verifyBtn.disabled = true;
        statusEl.textContent = 'Verifying on-chain with TronGrid...';
        statusEl.className = 'alert';
        try {
          let txToVerify = rawInput;
          let secretToUse = secret;
          if (rawInput.startsWith('trc20:')) {
            const parts = rawInput.split(':');
            if (parts.length !== 3) throw new Error('Backup key format must be trc20:<txID>:<secret>');
            txToVerify = parts[1];
            secretToUse = parts[2];
          }
          const res = await verifyOnTronGrid(txToVerify, secretToUse);
          const license = `trc20:${res.txId}:${secretToUse}`;
          localStorage.setItem(LS_SECRET, secretToUse);
          localStorage.setItem(LS_LICENSE, license);
          unlockProUI(license);
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.className = 'alert neg';
        } finally {
          verifyBtn.disabled = false;
        }
      });
    }

    const dlKeyBtn = $('btn-download-key');
    if (dlKeyBtn) {
      dlKeyBtn.addEventListener('click', () => {
        const key = localStorage.getItem(LS_LICENSE) || '';
        if (!key) return;
        const blob = new Blob([key + '\n'], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'onchaintools-pro-key.txt';
        a.click();
      });
    }
  }

  // 5. Pro Toolkit (Client-side CSV PnL Normalizer & Full Arbitrage Dataset Export)
  function splitCsv(line, delim) {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { q = !q; }
      else if (c === delim && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }

  function processCsvText(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error('CSV needs header + at least 1 row');
    const delim = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
    const hdr = splitCsv(lines[0], delim).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const find = (arr) => hdr.findIndex((h) => arr.some((k) => h.includes(k)));
    const iDate = find(['time', 'date', 'created']);
    const iSym = find(['symbol', 'pair', 'market', 'contract', 'instid']);
    const iSide = find(['side', 'direction', 'type']);
    const iPrice = find(['execprice', 'avgprice', 'fillprice', 'price']);
    const iQty = find(['execqty', 'filled', 'quantity', 'qty', 'size', 'amount']);
    const iFee = find(['execfee', 'commission', 'fee']);
    const iPnl = find(['closedpnl', 'realizedpnl', 'profit', 'pnl']);
    if (iSym < 0) throw new Error('Could not detect Symbol/Pair column in CSV');

    let vol = 0, fees = 0, gross = 0;
    const out = ['Date,Symbol,Side,Price,Quantity,NotionalUSD,FeeUSD,GrossPnlUSD,NetPnlUSD'];
    for (let i = 1; i < lines.length; i++) {
      const c = splitCsv(lines[i], delim);
      if (c.length < 2) continue;
      const sym = (c[iSym] || '').toUpperCase();
      if (!sym) continue;
      const pr = iPrice >= 0 ? Math.abs(parseFloat(c[iPrice]) || 0) : 0;
      const qt = iQty >= 0 ? Math.abs(parseFloat(c[iQty]) || 0) : 0;
      const fe = iFee >= 0 ? Math.abs(parseFloat(c[iFee]) || 0) : 0;
      const pn = iPnl >= 0 ? (parseFloat(c[iPnl]) || 0) : 0;
      const not = pr * qt;
      const net = pn - fe;
      vol += not; fees += fe; gross += pn;
      out.push([iDate >= 0 ? c[iDate] : '', sym, iSide >= 0 ? c[iSide] : '', pr, qt, not.toFixed(2), fe.toFixed(4), pn.toFixed(4), net.toFixed(4)].join(','));
    }
    return { rows: out.length - 1, vol, fees, gross, net: gross - fees, csv: out.join('\n') };
  }

  function bindProTools() {
    const sampleBtn = $('btn-sample-csv');
    if (sampleBtn) {
      sampleBtn.addEventListener('click', () => {
        const sample = [
          'Time,Symbol,Side,ExecPrice,ExecQty,ExecFee,ClosedPnl',
          '2026-12-23 09:15:00,BTCUSDT,Buy,95800,0.15,2.874,0',
          '2026-12-23 14:40:00,BTCUSDT,Sell,97120,0.15,2.9136,198.00',
          '2026-12-24 02:10:00,SOLUSDT,Sell,194.5,25,1.4587,64.50'
        ].join('\n');
        const r = processCsvText(sample);
        const box = $('sample-preview-out');
        if (box) {
          box.style.display = 'block';
          box.textContent = `Sample Preview (${r.rows} fills): Volume $${r.vol.toFixed(2)} | Fees $${r.fees.toFixed(2)} | Net PnL +$${r.net.toFixed(2)}`;
        }
      });
    }

    const fileEl = $('pro-csv-file');
    let latestCsv = '';
    if (fileEl) {
      fileEl.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        try {
          const r = processCsvText(text);
          latestCsv = r.csv;
          $('pro-csv-summary').textContent = `Processed ${r.rows} trades | Volume: $${r.vol.toFixed(2)} | Total Fees: $${r.fees.toFixed(2)} | Net PnL: $${r.net.toFixed(2)}`;
          $('btn-dl-normalized').style.display = 'inline-flex';
        } catch (err) {
          $('pro-csv-summary').textContent = 'Error: ' + err.message;
        }
      });
    }

    const dlCsvBtn = $('btn-dl-normalized');
    if (dlCsvBtn) {
      dlCsvBtn.addEventListener('click', () => {
        if (!latestCsv) return;
        const blob = new Blob([latestCsv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'normalized-pnl-report.csv';
        a.click();
      });
    }

    const dlSnapBtn = $('btn-dl-screener');
    if (dlSnapBtn) {
      dlSnapBtn.addEventListener('click', async () => {
        const res = await fetch((CFG.basePath || '') + '/data/market-snapshot.json');
        const snap = await res.json();
        const lines = ['Symbol,PriceUSD,BestShortEx,ShortRate8hPct,BestLongEx,LongRate8hPct,Spread8hPct,EstAPR_Pct,Strategy,SuggestedGridLow,SuggestedGridHigh'];
        for (const a of snap.assets || []) {
          lines.push([a.symbol, a.price, a.bestShortEx, a.bestShortRate, a.bestLongEx, a.bestLongRate, a.bestSpread8h, a.estAprPct, `"${a.strategy}"`, a.suggestedGridLow, a.suggestedGridHigh].join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'funding-arbitrage-screener.csv';
        link.click();
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindFundingCalc();
    bindGridCalc();
    bindFeeCalc();
    initCheckout();
    bindProTools();
  });
})();
