(function () {
  const CFG = window.DU_CONFIG || {};
  const API = (CFG.workerUrl || '').replace(/\/$/, '');
  const LS_KEY = 'du_api_key_v1';

  function $(id) { return document.getElementById(id); }

  function copyText(text, btn) {
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = prev; }, 1200);
    }
  }

  function bindCopyButtons() {
    document.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sel = btn.getAttribute('data-copy');
        const el = document.querySelector(sel);
        const val = el ? (el.value !== undefined ? el.value : el.textContent) : '';
        copyText(String(val || '').trim(), btn);
      });
    });
  }

  function initCodeTabs() {
    const btns = document.querySelectorAll('.tab-btn[data-tab]');
    if (!btns.length) return;
    btns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-tab');
        btns.forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('[data-tab-panel]').forEach((p) => {
          p.style.display = p.getAttribute('data-tab-panel') === id ? 'block' : 'none';
        });
      });
    });
  }

  // Landing demo checkout sheet
  function initLandingDemo() {
    const qrBox = $('demo-qr');
    if (!qrBox || !window.renderQrSvg) return;
    const addr = CFG.platformWallet || 'TEbTrND97PJ767xNAP2Zm2GbvHhnMS86wu';
    qrBox.innerHTML = window.renderQrSvg(addr, 160);

    const timerEl = $('demo-timer');
    let left = 29 * 60 + 48;
    setInterval(() => {
      if (left <= 0 || $('demo-sheet')?.getAttribute('data-paid') === '1') return;
      left--;
      const m = String(Math.floor(left / 60)).padStart(2, '0');
      const s = String(left % 60).padStart(2, '0');
      if (timerEl) timerEl.textContent = `${m}:${s}`;
    }, 1000);

    const simBtn = $('btn-demo-simulate');
    if (simBtn) {
      simBtn.addEventListener('click', () => {
        const sheet = $('demo-sheet');
        const paid = sheet.getAttribute('data-paid') === '1';
        const statusBar = $('demo-status');
        const statusTxt = $('demo-status-text');
        if (!paid) {
          sheet.setAttribute('data-paid', '1');
          statusBar.className = 'status-bar status-paid';
          statusTxt.innerHTML = '<span class="dot dot-green" style="margin-right:6px;"></span>Confirmed on TRON · Webhook sent';
          simBtn.textContent = 'Reset Demo';
        } else {
          sheet.setAttribute('data-paid', '0');
          statusBar.className = 'status-bar';
          statusTxt.innerHTML = '<span class="dot dot-teal" style="margin-right:6px;"></span>Waiting for TRC-20 transfer';
          simBtn.textContent = 'Simulate payment';
        }
      });
    }

    // Merchant registration form on landing page
    const regForm = $('form-register');
    if (regForm) {
      regForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const tronAddress = ($('reg-tron').value || '').trim();
        const webhookUrl = ($('reg-webhook').value || '').trim();
        const brandName = ($('reg-brand').value || '').trim();
        const out = $('reg-output');
        const btn = $('btn-reg-submit');

        if (!API) {
          out.style.display = 'block';
          out.className = 'callout';
          out.innerHTML = 'API Worker URL is not configured yet. Deploy <code>worker/worker.mjs</code> via <code>node scripts/deploy-worker.mjs</code> to activate live key generation.';
          return;
        }
        btn.disabled = true;
        out.style.display = 'block';
        out.className = 'callout';
        out.textContent = 'Generating API key...';
        try {
          const res = await fetch(`${API}/v1/merchants`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tronAddress, webhookUrl, brandName })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          localStorage.setItem(LS_KEY, data.apiKey);
          out.className = 'callout callout-ok';
          out.innerHTML =
            `<div><strong>Account created (10 free invoices).</strong> Save both secrets:</div>` +
            `<div class="mono" style="margin-top:6px;word-break:break-all;">API Key: ${data.apiKey}</div>` +
            `<div class="mono" style="margin-top:4px;word-break:break-all;">Webhook Secret: ${data.webhookSecret}</div>` +
            `<div style="margin-top:10px;"><a class="btn btn-sm" href="${CFG.basePath}/dashboard/">Open Dashboard</a></div>`;
        } catch (err) {
          out.className = 'callout callout-err';
          out.textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      });
    }
  }

  // Hosted Checkout page (/pay/?id=inv_...)
  async function initCheckoutPage() {
    const sheet = $('pay-sheet');
    if (!sheet) return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id') || '';
    const errBox = $('pay-error');
    const contentBox = $('pay-content');

    if (!API) {
      errBox.style.display = 'block';
      errBox.textContent = 'DirectUSDT API Worker is not yet deployed. Run node scripts/deploy-worker.mjs to connect live blockchain verification.';
      return;
    }
    if (!/^inv_[0-9a-f]{12,32}$/i.test(id)) {
      errBox.style.display = 'block';
      errBox.textContent = 'Missing or invalid invoice id in URL (?id=inv_...).';
      return;
    }

    let inv;
    try {
      const res = await fetch(`${API}/v1/invoices/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invoice not found');
      inv = data;
    } catch (err) {
      errBox.style.display = 'block';
      errBox.textContent = err.message;
      return;
    }

    contentBox.style.display = 'block';
    $('pay-merchant').textContent = inv.brandName || 'Merchant';
    $('pay-title').textContent = inv.title || 'Order Payment';
    $('pay-amount').textContent = `${inv.exactAmountUsdt} USDT`;
    $('pay-exact-val').textContent = inv.exactAmountUsdt;
    $('pay-addr-val').textContent = inv.tronAddress;
    if (inv.showBranding === false && $('pay-branding')) $('pay-branding').style.display = 'none';
    if (window.renderQrSvg) $('pay-qr').innerHTML = window.renderQrSvg(inv.tronAddress, 184);

    const statusBar = $('pay-status-bar');
    const statusText = $('pay-status-text');
    const timerEl = $('pay-timer');
    const paidBox = $('pay-paid-box');
    const activeBox = $('pay-active-box');

    function showPaid(txId) {
      activeBox.style.display = 'none';
      paidBox.style.display = 'block';
      statusBar.className = 'status-bar status-paid';
      statusText.innerHTML = '<span class="dot dot-green" style="margin-right:6px;"></span>Payment confirmed on TRON';
      if (timerEl) timerEl.textContent = 'Paid';
      const link = $('pay-tx-link');
      link.href = `https://tronscan.org/#/transaction/${txId}`;
      link.textContent = `${txId.slice(0, 12)}...${txId.slice(-10)}`;
      if (inv.returnUrl) {
        const ret = $('pay-return-link');
        ret.href = inv.returnUrl;
        ret.style.display = 'inline-flex';
      }
    }

    if (inv.status === 'paid') {
      showPaid(inv.txId);
      return;
    }
    if (inv.status === 'expired') {
      statusBar.className = 'status-bar status-err';
      statusText.innerHTML = '<span class="dot dot-red" style="margin-right:6px;"></span>Invoice expired';
      if (timerEl) timerEl.textContent = '00:00';
      return;
    }

    let stopped = false;
    function tickTimer() {
      const rem = Math.max(0, Math.floor((inv.expiresAtMs - Date.now()) / 1000));
      const m = String(Math.floor(rem / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      if (timerEl) timerEl.textContent = `${m}:${s}`;
      if (rem <= 0 && !stopped) {
        stopped = true;
        statusBar.className = 'status-bar status-err';
        statusText.innerHTML = '<span class="dot dot-red" style="margin-right:6px;"></span>Invoice expired';
      }
    }
    tickTimer();
    const timerHandle = setInterval(tickTimer, 1000);

    async function poll() {
      if (stopped) return;
      try {
        const res = await fetch(`${API}/v1/invoices/${encodeURIComponent(id)}/verify`, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'paid' && data.txId) {
          stopped = true;
          clearInterval(timerHandle);
          showPaid(data.txId);
        } else if (data.status === 'expired') {
          stopped = true;
          clearInterval(timerHandle);
          statusBar.className = 'status-bar status-err';
          statusText.innerHTML = '<span class="dot dot-red" style="margin-right:6px;"></span>Invoice expired';
        }
      } catch {}
    }

    const pollHandle = setInterval(() => {
      if (stopped) { clearInterval(pollHandle); return; }
      poll();
    }, 6000);

    $('btn-pay-check')?.addEventListener('click', poll);
  }

  // Merchant Dashboard (/dashboard/)
  function initDashboard() {
    const loginForm = $('dash-login-form');
    if (!loginForm) return;
    const keyInput = $('dash-api-key');
    const saved = localStorage.getItem(LS_KEY) || '';
    if (saved) keyInput.value = saved;

    const msg = $('dash-msg');
    const panel = $('dash-panel');
    let currentKey = '';

    async function api(path, opts = {}) {
      if (!API) throw new Error('API Worker URL is not configured yet. Deploy worker/worker.mjs first.');
      const res = await fetch(`${API}${path}`, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${currentKey}`,
          ...(opts.headers || {})
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      return data;
    }

    async function loadProfile() {
      msg.style.display = 'none';
      const data = await api('/v1/merchants/me');
      localStorage.setItem(LS_KEY, currentKey);
      panel.style.display = 'block';
      $('d-merchant-id').textContent = data.merchantId;
      $('d-wallet').textContent = data.tronAddress;
      $('d-credits').textContent = String(data.creditsRemaining);
      $('d-paid-count').textContent = String(data.totalPaidInvoices);
      $('d-plan').textContent = data.plan;
      $('d-webhook-url').value = data.webhookUrl || '';
      $('d-brand').value = data.brandName || '';
      $('d-whsec').textContent = data.webhookSecret;

      const tbody = $('d-invoices-body');
      const rows = data.recentInvoices || [];
      tbody.innerHTML = rows.length
        ? rows.map((r) => `
          <tr>
            <td class="mono"><a href="${CFG.basePath}/pay/?id=${r.id}">${r.id}</a></td>
            <td>${r.title || r.orderId || '-'}</td>
            <td class="mono">${r.exactAmountUsdt} USDT</td>
            <td class="mono">${r.status}</td>
            <td class="mono">${r.txId ? `<a href="https://tronscan.org/#/transaction/${r.txId}" target="_blank" rel="noopener">${r.txId.slice(0, 10)}...</a>` : '-'}</td>
          </tr>`).join('')
        : '<tr><td colspan="5" style="color:var(--ink-muted);">No invoices yet.</td></tr>';
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      currentKey = keyInput.value.trim();
      try {
        await loadProfile();
      } catch (err) {
        panel.style.display = 'none';
        msg.style.display = 'block';
        msg.className = 'callout callout-err';
        msg.textContent = err.message;
      }
    });

    $('dash-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/v1/merchants/me', {
          method: 'PATCH',
          body: JSON.stringify({
            webhookUrl: $('d-webhook-url').value.trim(),
            brandName: $('d-brand').value.trim()
          })
        });
        await loadProfile();
        msg.style.display = 'block';
        msg.className = 'callout callout-ok';
        msg.textContent = 'Settings saved.';
      } catch (err) {
        msg.style.display = 'block';
        msg.className = 'callout callout-err';
        msg.textContent = err.message;
      }
    });

    $('dash-invoice-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const inv = await api('/v1/invoices', {
          method: 'POST',
          body: JSON.stringify({
            amountUsdt: Number($('inv-amount').value),
            title: $('inv-title').value.trim() || 'Payment',
            orderId: $('inv-order').value.trim()
          })
        });
        $('dash-inv-out').style.display = 'block';
        $('dash-inv-out').className = 'callout callout-ok';
        $('dash-inv-out').innerHTML = `Link ready: <a class="mono" href="${inv.checkoutUrl}">${inv.checkoutUrl}</a> (${inv.exactAmountUsdt} USDT)`;
        await loadProfile();
      } catch (err) {
        $('dash-inv-out').style.display = 'block';
        $('dash-inv-out').className = 'callout callout-err';
        $('dash-inv-out').textContent = err.message;
      }
    });

    document.querySelectorAll('[data-topup]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pack = btn.getAttribute('data-topup');
        try {
          const inv = await api('/v1/billing/topup', {
            method: 'POST',
            body: JSON.stringify({ pack })
          });
          window.location.href = `${CFG.basePath}/pay/?id=${inv.id}`;
        } catch (err) {
          msg.style.display = 'block';
          msg.className = 'callout callout-err';
          msg.textContent = err.message;
        }
      });
    });

    if (saved && API) {
      currentKey = saved;
      loadProfile().catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindCopyButtons();
    initCodeTabs();
    initLandingDemo();
    initCheckoutPage();
    initDashboard();
  });
})();
