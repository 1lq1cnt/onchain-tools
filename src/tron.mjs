import crypto from 'node:crypto';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const TRANSFER_EVENT_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export function decodeTronAddress(address) {
  if (typeof address !== 'string' || address.length < 30 || address[0] !== 'T') {
    throw new Error(`Invalid TRON address format: ${address}`);
  }
  let num = 0n;
  for (const ch of address) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error(`Invalid Base58 character "${ch}" in ${address}`);
    num = num * 58n + BigInt(idx);
  }
  let hex = num.toString(16);
  if (hex.length % 2 !== 0) hex = '0' + hex;

  let leadingZeros = 0;
  for (const ch of address) {
    if (ch === '1') leadingZeros++;
    else break;
  }
  const buf = Buffer.concat([Buffer.alloc(leadingZeros), Buffer.from(hex, 'hex')]);
  if (buf.length !== 25 || buf[0] !== 0x41) {
    throw new Error(`Invalid TRON address payload length or prefix: ${address}`);
  }
  const payload = buf.subarray(0, 21);
  const checksum = buf.subarray(21, 25);
  const h1 = crypto.createHash('sha256').update(payload).digest();
  const h2 = crypto.createHash('sha256').update(h1).digest();
  if (!checksum.equals(h2.subarray(0, 4))) {
    throw new Error(`TRON Base58Check checksum mismatch: ${address}`);
  }
  const hex41 = payload.toString('hex').toLowerCase();
  return {
    base58: address,
    hex41,
    hex20: hex41.slice(2)
  };
}

export function deriveOrderTag(secretHex, salt = 'onchain-tools-trc20-v1', iterations = 600000) {
  if (typeof secretHex !== 'string' || !/^[0-9a-f]{32,64}$/i.test(secretHex)) {
    throw new Error('Secret must be a 32..64-char hex string');
  }
  const derived = crypto.pbkdf2Sync(
    Buffer.from(secretHex.toLowerCase(), 'hex'),
    Buffer.from(salt, 'utf8'),
    iterations,
    32,
    'sha256'
  );
  const num = derived.readUInt32BE(0);
  return (num % 8999) + 1001; // 1001..9999
}

export function deriveOrderAmount(secretHex, basePriceUsd = 9, salt = 'onchain-tools-trc20-v1', iterations = 600000) {
  const tag = deriveOrderTag(secretHex, salt, iterations);
  const micro = BigInt(basePriceUsd) * 1_000_000n + BigInt(tag) * 100n;
  const formatted = `${basePriceUsd}.${String(tag).padStart(4, '0')}`;
  return {
    tag,
    micro: micro.toString(),
    formatted
  };
}

export function verifyTrc20Receipt({ txInfo, secretHex, expectedToAddress, usdtContract, basePriceUsd = 9, salt, iterations }) {
  if (!txInfo || typeof txInfo !== 'object' || !txInfo.id) {
    return { ok: false, reason: 'Transaction not found or not yet confirmed on TRON' };
  }
  const receiptResult = txInfo.receipt?.result;
  if (receiptResult && receiptResult !== 'SUCCESS') {
    return { ok: false, reason: `Transaction failed on-chain (${receiptResult})` };
  }
  const targetTo = decodeTronAddress(expectedToAddress);
  const targetContract = decodeTronAddress(usdtContract);
  const expected = deriveOrderAmount(secretHex, basePriceUsd, salt, iterations);

  const logs = Array.isArray(txInfo.log) ? txInfo.log : [];
  for (const log of logs) {
    const logAddr = String(log.address || '').toLowerCase().replace(/^0x|^41/, '');
    if (logAddr !== targetContract.hex20) continue;
    const topics = Array.isArray(log.topics) ? log.topics.map((t) => String(t).toLowerCase().replace(/^0x/, '')) : [];
    if (topics[0] !== TRANSFER_EVENT_TOPIC || topics.length < 3) continue;
    const toTopicHex20 = topics[2].slice(-40);
    if (toTopicHex20 !== targetTo.hex20) continue;
    const rawDataHex = String(log.data || '0').replace(/^0x/, '') || '0';
    const amountMicro = BigInt('0x' + rawDataHex);
    if (amountMicro === BigInt(expected.micro)) {
      return {
        ok: true,
        txId: txInfo.id,
        amountFormatted: expected.formatted,
        amountMicro: amountMicro.toString(),
        blockNumber: txInfo.blockNumber || null
      };
    }
  }
  return {
    ok: false,
    reason: `No confirmed USDT TRC-20 transfer of ${expected.formatted} USDT to ${expectedToAddress} found in transaction`
  };
}
