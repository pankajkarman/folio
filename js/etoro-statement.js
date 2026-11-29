async function parseEtoroWorkbook(buffer) {
  const {sheets, date1904} = await readStatementWorkbook(buffer);
  return normalizeEtoroSheets(sheets, date1904);
}

function normalizeEtoroSheets(sheets, date1904 = false) {
  const text = value => String(value ?? '').trim();
  let whichDate = 0;
  for (const sheet of sheets) for (const row of sheet) for (const value of row) {
    const slashDate = typeof value === 'string' && value.match(/^\s*(\d{1,2})\/(\d{1,2})\/\d{4}(?:\s|$)/);
    if (slashDate) whichDate |= Number(slashDate[1]) > 12 ? 1 : Number(slashDate[2]) > 12 ? 2 : 0;
  }
  const amount = value => {
    const cleaned = text(value).replace(/^\((.+)\)$/, '-$1').replace(/[$€£,\s]/g, '').replace(/−/g, '-');
    return Number.isFinite(n(cleaned)) ? n(cleaned) : NaN;
  };
  const formatDate = (y, m, d, H = 0, M = 0, S = 0) => {
    if (y < 1900 || y > 9999 || H >= 24 || M >= 60 || S >= 60) return '';
    const date = new Date(Date.UTC(y, m - 1, d, H, M, S));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return '';
    return date.toISOString().slice(0, H || M || S ? 19 : 10);
  };
  const date = value => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value < 0 || value > 2958465 || (!date1904 && Math.floor(value) === 60)) return '';
      const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, value >= 61 ? 30 : 31);
      const parsed = new Date(epoch + Math.round(value * 86400) * 1000);
      return formatDate(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate(),
        parsed.getUTCHours(), parsed.getUTCMinutes(), parsed.getUTCSeconds());
    }
    const raw = text(value);
    const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\.\d+)?Z?$/);
    if (iso) return formatDate(...iso.slice(1).map(part => Number(part || 0)));
    if (/^[A-Za-z]{3,9} \d{1,2}, \d{4}$/.test(raw)) {
      const parsed = new Date(raw + ' GMT');
      return Number.isFinite(+parsed) ? parsed.toISOString().slice(0, 10) : '';
    }
    const local = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i);
    if (!local) return '';
    const [first, second, year, hour, minute, secondOfMinute] = local.slice(1, 7).map(part => Number(part || 0));
    const meridiem = local[7]?.toUpperCase();
    const hour24 = meridiem ? hour % 12 + (meridiem === 'PM' ? 12 : 0) : hour;
    const monthFirst = second > 12 || (first <= 12 && whichDate === 2 && raw.includes('/'));
    return formatDate(year < 100 ? 2000 + year : year, monthFirst ? first : second, monthFirst ? second : first,
      hour24, minute, secondOfMinute);
  };
  const table = (rows, headers) => {
    const offset = rows.findIndex(row => headers.every(header => row.some(value => norm(value) === header)));
    return offset < 0 ? [] : rows.slice(offset + 1).map(row => Object.fromEntries(
      Array.from(rows[offset], (header, index) => [norm(header), row[index] ?? ''])));
  };
  const get = (row, ...keys) => keys.map(key => row[key]).find(value => text(value) !== '') ?? '';
  const ticker = value => {
    const label = text(value);
    return (label.match(/\(([A-Z0-9.^/:-]+)\)$/i)?.[1] || label.split('/')[0]).trim().toUpperCase().slice(0, 60);
  };
  const currency = row => {
    const code = text(get(row, 'currency', 'currencyoftransaction')).toUpperCase();
    if (/^[A-Z]{3}$/.test(code)) return code;
    return Object.keys(row).some(key => key === 'amountusd' || key === 'profitusd' || key === 'netdividendreceivedusd')
      ? 'USD' : Object.keys(row).some(key => key === 'amounteur' || key === 'profiteur' || key === 'netdividendreceivedeur') ? 'EUR' : 'USD';
  };
  const create = (date, type, symbol, quantity, amount, currency, fields = {}, fee = '') => ({
    broker: 'eToro', date, type, symbol, quantity: Number.isFinite(quantity) ? quantity : '',
    amount: Number.isFinite(amount) ? amount : '', currency, fee, fields
  });
  const units = row => Math.abs(amount(get(row, 'unitscontracts', 'units', 'quantity', 'shares')));
  const cash = row => amount(get(row, 'amount', 'amountusd', 'amounteur', 'amountinusd', 'proceeds', 'netcash', 'total', 'value'));
  const positionId = row => text(get(row, 'positionid')).slice(0, 80);
  const inventoryExcluded = row => /cfd|option|futures/i.test(text(get(row, 'assettype', 'type'))) ||
    /short|sell/i.test(text(get(row, 'longshort', 'side')));
  const activity = sheets.flatMap(rows => table(rows, ['date', 'type']));
  const closed = sheets.flatMap(rows => table(rows, ['positionid', 'opendate', 'closedate']));
  const dividends = sheets.flatMap(rows => table(rows, ['dateofpayment', 'instrumentname']));
  const holdings = sheets.flatMap(rows => table(rows, ['snapshotdate', 'positionid', 'asset']));
  const recordedCloses = new Set();
  const records = [];
  let skipped = 0;
  for (const row of closed) {
    const id = positionId(row), open = date(row.opendate), close = date(row.closedate);
    const symbol = ticker(get(row, 'ticker', 'symbol', 'action'));
    const c = currency(row), quantity = units(row), cost = cash(row);
    const profit = amount(get(row, 'profit' + c.toLowerCase(), 'profit', 'profitloss'));
    const profitEur = amount(row.profiteur);
    if (!id || !open || !close || !symbol || !(quantity > 0) || !(cost > 0) || !Number.isFinite(profit)) {
      skipped++;
      continue;
    }
    const excluded = inventoryExcluded(row);
    const fields = {positionId: id, assetCategory: text(get(row, 'assettype', 'type')), inventoryExcluded: excluded};
    records.push(create(open, 'BUY', symbol, quantity, -cost, c, {...fields, tradePrice: cost / quantity}));
    records.push(create(close, 'SELL', symbol, quantity, cost + profit, c,
      {...fields, tradePrice: (cost + profit) / quantity, costBasis: cost, fifoPnlRealized: profit,
        ...(Number.isFinite(profitEur) ? {fifoPnlRealizedInBase: profitEur} : {})}));
    recordedCloses.add(id);
  }

  const openingById = new Map(activity.filter(row => norm(row.type) === 'openposition').map(row => [positionId(row), row]));
  const balanceByCurrency = new Map();
  for (const row of activity) {
    const when = date(row.date), kind = norm(row.type), c = currency(row), id = positionId(row);
    if (!when || !kind) { skipped++; continue; }
    const balance = amount(get(row, 'balance', 'cashbalance', 'accountbalance'));
    if (Number.isFinite(balance) && (!balanceByCurrency.has(c) || when >= balanceByCurrency.get(c).date)) {
      balanceByCurrency.set(c, create(when, 'CashReportCurrency', '', NaN, balance, c, {endingCash: balance}));
    }
    const details = text(get(row, 'details', 'description')).slice(0, 240);
    const symbol = ticker(get(row, 'ticker', 'symbol', 'instrument', 'asset', 'details'));
    const fields = {positionId: id, assetCategory: text(get(row, 'assettype')), description: details,
      inventoryExcluded: inventoryExcluded(row)};
    const value = cash(row), quantity = units(row);
    if (kind === 'openposition' || kind === 'positionclosed' || kind === 'closeposition') {
      if (id && recordedCloses.has(id)) continue;
      const buy = kind === 'openposition';
      const cost = buy ? value : id ? cash(openingById.get(id) || {}) : NaN;
      const profit = amount(get(row, 'realizedequitychange', 'profit' + c.toLowerCase(), 'profit'));
      if (!symbol || !(quantity > 0) || (buy ? !(cost > 0) : !Number.isFinite(profit))) { skipped++; continue; }
      // Account Activity's closing Amount can be either proceeds or PnL, depending on the export version.
      const proceeds = cost + profit;
      records.push(create(when, buy ? 'BUY' : 'SELL', symbol, quantity, buy ? -cost : proceeds, c, buy
        ? {...fields, tradePrice: cost / quantity}
        : {...fields, ...(Number.isFinite(cost) ? {costBasis: cost, tradePrice: proceeds / quantity} : {}), fifoPnlRealized: profit}));
      continue;
    }
    if (!Number.isFinite(value)) { skipped++; continue; }
    let type = text(row.type), sign = 0;
    if (/fee|commission|sdrt|tax/.test(kind)) type = /tax|sdrt/.test(kind) ? 'Withholding Tax' : 'Fee';
    else if (/^(deposit|transfereurusd)/.test(kind) || /^withdraw.*cancel/.test(kind)) { type = 'Deposit'; sign = 1; }
    else if (/^(withdraw|transferusdeur)/.test(kind)) { type = 'Withdrawal'; sign = -1; }
    else if (/dividend/.test(kind)) type = 'Dividend';
    else if (/interest/.test(kind)) type = 'Interest';
    else if (/^(buy|sell)$/.test(kind)) { type = kind.toUpperCase(); sign = kind === 'buy' ? -1 : 1; }
    const transactionId = text(get(row, 'transactionid')).slice(0, 100);
    if (transactionId) fields.transactionID = transactionId;
    const fee = amount(get(row, 'fee', 'commission'));
    records.push(create(when, type, ['Deposit', 'Withdrawal'].includes(type) ? '' : symbol, quantity,
      sign ? sign * Math.abs(value) : value, c, fields, Number.isFinite(fee) ? fee : ''));
  }
  if (!records.some(record => record.type === 'Dividend')) for (const row of dividends) {
    const when = date(row.dateofpayment), symbol = ticker(row.instrumentname), c = currency(row);
    const value = amount(get(row, 'netdividendreceived' + c.toLowerCase(), 'netdividendreceived'));
    if (when && symbol && Number.isFinite(value)) records.push(create(when, 'Dividend', symbol, NaN, value, c, {positionId: positionId(row)}));
    else skipped++;
  }
  for (const row of holdings) {
    const when = date(row.snapshotdate), symbol = ticker(row.asset), id = positionId(row);
    const quantity = units(row), usd = amount(get(row, 'valueinusd', 'valueusd')), eur = amount(get(row, 'valueineur', 'valueeur'));
    if (!when || !symbol || !id || !(quantity > 0) || !Number.isFinite(usd)) { skipped++; continue; }
    const fields = {positionId: id, assetCategory: text(row.type), positionValue: usd};
    if (usd > 0 && eur > 0) Object.assign(fields, {baseCurrency: 'EUR', fxRateToBase: eur / usd});
    const opening = openingById.get(id);
    const cost = opening ? cash(opening) : NaN;
    if (cost > 0 && units(opening) === quantity) fields.costBasisMoney = cost;
    if (!inventoryExcluded(row)) records.push(create(when, 'OpenPosition', symbol, quantity, usd, 'USD', fields));
  }
  const nav = [];
  for (const sheet of sheets) {
    const summaryRow = label => sheet.find(row => row.some(value => norm(value) === label));
    const field = label => {
      const row = summaryRow(label);
      return row?.slice(row.findIndex(value => norm(value) === label) + 1).find(value => text(value) !== '');
    };
    const summaryHeader = summaryRow('unrealizedaccountsummary');
    const eurColumn = summaryHeader?.findIndex(value => norm(value) === 'totaleur') ?? -1;
    const usdColumn = summaryHeader?.findIndex(value => norm(value) === 'totalusd') ?? -1;
    const endRow = summaryRow('endingunrealizedequity');
    if (!endRow) continue;
    const useEur = eurColumn >= 0 && Number.isFinite(amount(endRow[eurColumn]));
    const currencyColumn = useEur ? eurColumn : usdColumn;
    const equity = label => currencyColumn >= 0 ? amount(summaryRow(label)?.[currencyColumn]) : amount(field(label));
    const ending = equity('endingunrealizedequity');
    if (!Number.isFinite(ending)) continue;
    const period = sheet.slice(0, 40).flat().map(text).map(value => value.split(/\s+to\s+/i))
      .find(pair => pair.length === 2 && pair.every(value => date(value)));
    const from = date(field('startdate') ?? period?.[0]).slice(0, 10);
    const to = date(field('enddate') ?? period?.[1]).slice(0, 10);
    if (!from || !to || from > to) continue;
    const summaryHeading = sheet.slice(0, 40).flat().map(norm).find(value => /^unrealizedaccountsummary(usd|eur|gbp)$/.test(value));
    const c = useEur ? 'EUR' : summaryHeading ? summaryHeading.slice(-3).toUpperCase() : 'USD';
    const prior = new Date(from + 'T00:00:00Z');
    prior.setUTCDate(prior.getUTCDate() - 1);
    const beginning = equity('beginningunrealizedequity');
    for (const [when, total] of [[prior.toISOString().slice(0, 10), beginning], [to, ending]]) {
      if (Number.isFinite(total)) nav.push(create(when, 'EquitySummaryByReportDateInBase', '', NaN, NaN, c, {total, periodBoundary: true}));
    }
  }
  const out = [...records, ...balanceByCurrency.values(), ...nav];
  if (!out.length) throw new Error('No eToro transactions found. Use the English eToro Account Statement with Account Activity or Closed Positions.');
  return {out, skipped};
}
