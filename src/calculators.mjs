export function calcFundingArbitrage({
  capitalUsd = 1000,
  rateShort8hPct = 0.03,
  rateLong8hPct = 0.0,
  entryExitFeePct = 0.16
}) {
  const cap = Math.max(0, Number(capitalUsd) || 0);
  const shortRate = Number(rateShort8hPct) || 0;
  const longRate = Number(rateLong8hPct) || 0;
  const feePct = Math.max(0, Number(entryExitFeePct) || 0);

  // Delta-neutral: Short high-funding perp (+shortRate received) + Long low-funding perp or Spot (-longRate paid)
  const netSpread8hPct = shortRate - longRate;
  const dailyPct = netSpread8hPct * 3;
  const aprPct = dailyPct * 365;
  const dailyUsd = (cap * dailyPct) / 100;
  const monthlyUsd = dailyUsd * 30;
  const roundtripFeeUsd = (cap * feePct) / 100;
  const breakevenHours = dailyUsd > 0 ? (roundtripFeeUsd / (dailyUsd / 24)) : Infinity;

  return {
    netSpread8hPct: Number(netSpread8hPct.toFixed(4)),
    dailyPct: Number(dailyPct.toFixed(4)),
    aprPct: Number(aprPct.toFixed(2)),
    dailyUsd: Number(dailyUsd.toFixed(2)),
    monthlyUsd: Number(monthlyUsd.toFixed(2)),
    roundtripFeeUsd: Number(roundtripFeeUsd.toFixed(2)),
    breakevenHours: Number.isFinite(breakevenHours) ? Number(breakevenHours.toFixed(1)) : null
  };
}

export function calcGridBot({
  lowerPrice,
  upperPrice,
  grids = 20,
  investmentUsd = 1000,
  makerFeePct = 0.02,
  leverage = 1
}) {
  const low = Number(lowerPrice);
  const high = Number(upperPrice);
  const n = Math.max(2, Math.min(500, Math.floor(Number(grids) || 2)));
  const inv = Math.max(0, Number(investmentUsd) || 0);
  const fee = Math.max(0, Number(makerFeePct) || 0);
  const lev = Math.max(1, Math.min(50, Number(leverage) || 1));

  if (!(low > 0) || !(high > low)) {
    throw new Error('upperPrice must be greater than lowerPrice > 0');
  }

  const stepUsd = (high - low) / n;
  const midPrice = (high + low) / 2;
  const grossGridPct = (stepUsd / midPrice) * 100;
  const roundtripFeePct = fee * 2;
  const netGridPct = grossGridPct - roundtripFeePct;
  const capitalPerGridUsd = (inv * lev) / n;
  const netProfitPerTriggerUsd = (capitalPerGridUsd * netGridPct) / 100;
  // Approximate long-grid liquidation price assuming average entry near midPrice and 0.5% maintenance margin
  const estLiqPrice = lev <= 1 ? 0 : Math.max(0, midPrice * (1 - (1 / lev) + 0.005));

  return {
    grids: n,
    stepUsd: Number(stepUsd.toFixed(6)),
    grossGridPct: Number(grossGridPct.toFixed(3)),
    netGridPct: Number(netGridPct.toFixed(3)),
    capitalPerGridUsd: Number(capitalPerGridUsd.toFixed(2)),
    netProfitPerTriggerUsd: Number(netProfitPerTriggerUsd.toFixed(3)),
    estLiqPrice: Number(estLiqPrice.toFixed(4)),
    profitable: netGridPct > 0
  };
}

function splitCsvLine(line, delimiter = ',') {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function normalizeTradeCsv(csvText, exchangeHint = 'Auto') {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error('CSV must contain a header row and at least one trade row');
  }

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const rawHeaders = splitCsvLine(lines[0], delimiter);
  const normHeaders = rawHeaders.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

  const findCol = (candidates) => normHeaders.findIndex((h) => candidates.some((c) => h.includes(c)));
  const idxDate = findCol(['time', 'date', 'created', 'timestamp']);
  const idxSymbol = findCol(['symbol', 'pair', 'market', 'contract', 'instid']);
  const idxSide = findCol(['side', 'direction', 'type']);
  const idxPrice = findCol(['execprice', 'avgprice', 'fillprice', 'price']);
  const idxQty = findCol(['execqty', 'filled', 'quantity', 'qty', 'size', 'amount']);
  const idxFee = findCol(['execfee', 'commission', 'fee']);
  const idxPnl = findCol(['closedpnl', 'realizedpnl', 'profit', 'pnl']);

  if (idxSymbol < 0 || (idxPrice < 0 && idxPnl < 0)) {
    throw new Error('Unrecognized CSV columns: expected Symbol and Price or PnL headers');
  }

  const detectedExchange =
    exchangeHint !== 'Auto'
      ? exchangeHint
      : normHeaders.includes('execfee') || normHeaders.includes('closedpnl')
      ? 'Bybit'
      : normHeaders.includes('realizedprofit') || normHeaders.includes('commission')
      ? 'Binance'
      : 'CEX';

  const rows = [];
  const bySymbol = {};
  let totalVolumeUsd = 0;
  let totalFeesUsd = 0;
  let totalGrossPnlUsd = 0;
  let winningTrades = 0;
  let closedTrades = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;
    const symbol = (cols[idxSymbol] || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!symbol) continue;
    const date = idxDate >= 0 ? cols[idxDate] : '';
    const side = idxSide >= 0 ? cols[idxSide].toUpperCase() : 'TRADE';
    const price = idxPrice >= 0 ? Math.abs(parseFloat(cols[idxPrice]) || 0) : 0;
    const qty = idxQty >= 0 ? Math.abs(parseFloat(cols[idxQty]) || 0) : 0;
    const fee = idxFee >= 0 ? Math.abs(parseFloat(cols[idxFee]) || 0) : 0;
    const pnl = idxPnl >= 0 ? parseFloat(cols[idxPnl]) || 0 : 0;
    const notional = Number((price * qty).toFixed(4));
    const netPnl = Number((pnl - fee).toFixed(4));

    totalVolumeUsd += notional;
    totalFeesUsd += fee;
    totalGrossPnlUsd += pnl;
    if (pnl !== 0) {
      closedTrades++;
      if (netPnl > 0) winningTrades++;
    }

    bySymbol[symbol] = bySymbol[symbol] || { trades: 0, volumeUsd: 0, feesUsd: 0, netPnlUsd: 0 };
    bySymbol[symbol].trades += 1;
    bySymbol[symbol].volumeUsd = Number((bySymbol[symbol].volumeUsd + notional).toFixed(2));
    bySymbol[symbol].feesUsd = Number((bySymbol[symbol].feesUsd + fee).toFixed(4));
    bySymbol[symbol].netPnlUsd = Number((bySymbol[symbol].netPnlUsd + netPnl).toFixed(4));

    rows.push({
      date,
      exchange: detectedExchange,
      symbol,
      side,
      price,
      qty,
      notionalUsd: notional,
      feeUsd: Number(fee.toFixed(6)),
      grossPnlUsd: Number(pnl.toFixed(6)),
      netPnlUsd: netPnl
    });
  }

  const outHeader = 'Date,Exchange,Symbol,Side,Price,Quantity,NotionalUSD,FeeUSD,GrossPnlUSD,NetPnlUSD';
  const outLines = rows.map((r) =>
    [r.date, r.exchange, r.symbol, r.side, r.price, r.qty, r.notionalUsd, r.feeUsd, r.grossPnlUsd, r.netPnlUsd]
      .map((v) => (String(v).includes(',') ? `"${v}"` : v))
      .join(',')
  );

  return {
    summary: {
      tradesCount: rows.length,
      totalVolumeUsd: Number(totalVolumeUsd.toFixed(2)),
      totalFeesUsd: Number(totalFeesUsd.toFixed(4)),
      totalGrossPnlUsd: Number(totalGrossPnlUsd.toFixed(4)),
      totalNetPnlUsd: Number((totalGrossPnlUsd - totalFeesUsd).toFixed(4)),
      winRatePct: closedTrades > 0 ? Number(((winningTrades / closedTrades) * 100).toFixed(1)) : 0
    },
    bySymbol,
    normalizedCsv: [outHeader, ...outLines].join('\n')
  };
}
