// Compact pure-JS QR Code SVG generator (Byte mode, ECC Level L, Versions 1..6, max 134 bytes)
(function (root) {
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // [version, size, totalDataBytes, ecBytesPerBlock, numBlocks, alignCenters]
  const VERSIONS = [
    null,
    [1, 21, 19, 7, 1, []],
    [2, 25, 34, 10, 1, [6, 18]],
    [3, 29, 55, 15, 1, [6, 22]],
    [4, 33, 80, 20, 1, [6, 26]],
    [5, 37, 108, 26, 1, [6, 30]],
    [6, 41, 136, 18, 2, [6, 34]]
  ];

  // BCH(15,5) format info for ECC Level L (01) and mask 0..7, pre-XORed with 0x5412
  function calcFormatBits(mask) {
    const data = (0b01 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function encodeData(bytes, ver) {
    const [, , totalData, ecPerBlock, blocks] = ver;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8); // Versions 1..9 use 8-bit length
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = totalData * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = new Uint8Array(totalData);
    for (let i = 0; i < bits.length / 8; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
      dataBytes[i] = b;
    }
    const pads = [0xec, 0x11];
    for (let i = bits.length / 8, p = 0; i < totalData; i++, p++) {
      dataBytes[i] = pads[p & 1];
    }

    const blockDataLen = Math.floor(totalData / blocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < blocks; b++) {
      const slice = dataBytes.subarray(b * blockDataLen, (b + 1) * blockDataLen);
      dataBlocks.push(slice);
      ecBlocks.push(rsCompute(slice, ecPerBlock));
    }

    const out = [];
    for (let i = 0; i < blockDataLen; i++) {
      for (let b = 0; b < blocks; b++) out.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < blocks; b++) out.push(ecBlocks[b][i]);
    }
    return out;
  }

  function makeMatrix(text) {
    const bytes = new TextEncoder().encode(String(text));
    const ver = VERSIONS.slice(1).find((v) => v[2] >= bytes.length + 2);
    if (!ver) throw new Error('QR payload too long (max ~134 bytes)');
    const [, size, , , , aligns] = ver;
    const mods = Array.from({ length: size }, () => new Int8Array(size));
    const reserved = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, v, isRes = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mods[r][c] = v ? 1 : 0;
      if (isRes) reserved[r][c] = 1;
    };

    // Finder patterns + separators
    const finder = (sr, sc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inBox && (
            dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
          );
          setMod(sr + dr, sc + dc, dark, true);
        }
      }
    };
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const dark = (i % 2) === 0;
      setMod(6, i, dark, true);
      setMod(i, 6, dark, true);
    }

    // Alignment patterns
    for (let i = 0; i < aligns.length; i++) {
      for (let j = 0; j < aligns.length; j++) {
        const cr = aligns[i], cc = aligns[j];
        if (reserved[cr][cc]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setMod(cr + dr, cc + dc, dark, true);
          }
        }
      }
    }

    // Dark module & reserve format info areas
    setMod(size - 8, 8, true, true);
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!reserved[8][i]) setMod(8, i, false, true);
        if (!reserved[i][8]) setMod(i, 8, false, true);
      }
    }
    for (let i = 0; i < 8; i++) {
      if (!reserved[8][size - 1 - i]) setMod(8, size - 1 - i, false, true);
      if (i < 7 && !reserved[size - 1 - i][8]) setMod(size - 1 - i, 8, false, true);
    }

    // Place data bits in zig-zag columns
    const codewords = encodeData(bytes, ver);
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let up = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (reserved[r][c]) continue;
          const bit = bitIdx < totalBits ? (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
          bitIdx++;
          mods[r][c] = bit;
        }
      }
      up = !up;
    }

    // Choose lowest penalty mask among 0..3 (fast, reliable)
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0
    ];
    let bestMask = 0;
    let bestScore = Infinity;
    for (let m = 0; m < maskFns.length; m++) {
      const fn = maskFns[m];
      let darkCount = 0;
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          const v = reserved[r][c] ? mods[r][c] : (mods[r][c] ^ (fn(r, c) ? 1 : 0));
          darkCount += v;
        }
      }
      const score = Math.abs((darkCount * 100) / (size * size) - 50);
      if (score < bestScore) { bestScore = score; bestMask = m; }
    }

    const fn = maskFns[bestMask];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!reserved[r][c] && fn(r, c)) mods[r][c] ^= 1;
      }
    }

    // Write format bits
    const fmt = calcFormatBits(bestMask);
    const fmtBit = (i) => ((fmt >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) setMod(8, i, fmtBit(14 - i), true);
    setMod(8, 7, fmtBit(8), true);
    setMod(8, 8, fmtBit(7), true);
    setMod(7, 8, fmtBit(6), true);
    for (let i = 9; i <= 14; i++) setMod(14 - i, 8, fmtBit(14 - i), true);

    for (let i = 0; i < 8; i++) setMod(8, size - 1 - i, fmtBit(i), true);
    for (let i = 0; i < 7; i++) setMod(size - 7 + i, 8, fmtBit(14 - i), true);

    return { size, mods };
  }

  function renderQrSvg(text, sizePx = 176) {
    const { size, mods } = makeMatrix(text);
    const quiet = 2;
    const dim = size + quiet * 2;
    let d = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mods[r][c]) {
          d += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${dim}" height="${dim}" fill="#FFFFFF"/><path d="${d}" fill="#111111"/></svg>`;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { renderQrSvg, makeMatrix };
  } else {
    root.renderQrSvg = renderQrSvg;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
