// Universal WebCrypto TRON helpers (zero Node.js built-ins; runs on Cloudflare Workers & Node 20+)

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const textEncoder = new TextEncoder();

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

export function decodeBase58(str) {
  if (typeof str !== 'string' || str.length === 0) {
    throw new Error('Empty Base58 string');
  }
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
    throw new Error(`Invalid TRON address format: ${address}`);
  }
  const buf = decodeBase58(address);
  if (buf.length !== 25 || buf[0] !== 0x41) {
    throw new Error(`Invalid TRON address payload length or prefix: ${address}`);
  }
  const payload = buf.subarray(0, 21);
  const checksum = buf.subarray(21, 25);
  const h1 = await sha256Bytes(payload);
  const h2 = await sha256Bytes(h1);
  for (let i = 0; i < 4; i++) {
    if (checksum[i] !== h2[i]) {
      throw new Error(`TRON Base58Check checksum mismatch: ${address}`);
    }
  }
  const hex41 = bytesToHex(payload);
  return {
    base58: address,
    hex41,
    hex20: hex41.slice(2)
  };
}
