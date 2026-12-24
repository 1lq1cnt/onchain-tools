// DirectUSDT minimal JS/Edge SDK (zero dependencies; Node.js >= 20, Cloudflare Workers, Bun, Deno)

export class DirectUSDT {
  constructor({ apiKey, baseUrl }) {
    this.apiKey = apiKey;
    this.baseUrl = String(baseUrl || '').replace(/\/$/, '');
  }

  async _req(method, path, body) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `DirectUSDT HTTP ${res.status}`);
    return data;
  }

  createInvoice({ amountUsdt, orderId = '', title = 'Order Payment', returnUrl = '' }) {
    return this._req('POST', '/v1/invoices', { amountUsdt, orderId, title, returnUrl });
  }

  getInvoice(invoiceId) {
    return this._req('GET', `/v1/invoices/${encodeURIComponent(invoiceId)}`);
  }

  verifyInvoice(invoiceId) {
    return this._req('POST', `/v1/invoices/${encodeURIComponent(invoiceId)}/verify`, {});
  }
}

export async function verifyWebhookSignature(secret, headerValue, rawBodyString) {
  const parts = Object.fromEntries(
    String(headerValue || '').split(',').map((p) => p.split('='))
  );
  if (!parts.t || !parts.v1) return false;
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(`${parts.t}.${rawBodyString}`));
  const expected = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (expected.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}
