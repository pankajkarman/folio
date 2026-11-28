const revolutAccount = 'Revolut';
const revolutNavSeries = 'NAV:REVOLUT';
const estimatedRevolutNav = new WeakSet();

function normalizeRevolutRows(rows) {
  const headers = (rows[0] || []).map(norm);
  const columns = ['date', 'ticker', 'type', 'quantity', 'pricepershare', 'totalamount', 'currency', 'fxrate'];
  if (columns.some(column => !headers.includes(column))) {
    throw new Error('Select a Revolut investment transactions CSV with Date, Ticker, Type, Quantity, Price per share, Total Amount, Currency and FX Rate.');
  }
  const indices = new Map(columns.map(column => [column, headers.indexOf(column)]));
  const value = (row, column) => String(row[indices.get(column)] ?? '').trim();
  const decimal = text => {
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return NaN;
    return n(text);
  };
  const currencyAmount = (text, currency) => {
    const match = text.match(/^(?:([A-Z]{3})\s+)?([+-]?[\d,.]+)(?:\s+([A-Z]{3}))?$/i);
    if (!match || [match[1], match[3]].some(code => code && code.toUpperCase() !== currency)) return NaN;
    return decimal(match[2]);
  };
  const types = {
    'CASH TOP-UP': 'Deposit', 'CASH TOP UP': 'Deposit', 'CASH DEPOSIT': 'Deposit', 'CASH WITHDRAWAL': 'Withdrawal',
    DIVIDEND: 'Dividend', 'CASH DIVIDEND': 'Dividend',
    'WITHHOLDING TAX': 'Withholding Tax', 'DIVIDEND TAX': 'Withholding Tax', 'TAX WITHHOLDING': 'Withholding Tax',
    INTEREST: 'Interest', 'CASH INTEREST': 'Interest',
    'CUSTODY FEE': 'Fee', 'SERVICE FEE': 'Fee', 'TRADING FEE': 'Fee', 'REGULATORY FEE': 'Fee',
    'STOCK SPLIT': 'Corporate Action', 'STOCK SPIN-OFF': 'Corporate Action', 'STOCK MERGER': 'Corporate Action',
  };
  const baseCurrencies = new Set(rows.slice(1).filter(row => decimal(value(row, 'fxrate')) === 1)
    .map(row => value(row, 'currency').toUpperCase()).filter(currency => /^[A-Z]{3}$/.test(currency)));
  // The export quotes units of transaction currency per unit of statement currency.
  const baseCurrency = baseCurrencies.size === 1 ? baseCurrencies.values().next().value
    : baseCurrencies.size === 0 ? 'EUR' : '';
  const out = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    if (row.every(cell => !cell.trim())) continue;
    const date = value(row, 'date');
    const symbol = value(row, 'ticker').toUpperCase();
    const description = value(row, 'type').toUpperCase();
    const currency = value(row, 'currency').toUpperCase();
    const amount = currencyAmount(value(row, 'totalamount'), currency);
    const fx = decimal(value(row, 'fxrate'));
    const trade = description.match(/^(BUY|SELL)(?:\s*-\s*[A-Z ]+)?$/)?.[1];
    const type = trade || (Object.prototype.hasOwnProperty.call(types, description) ? types[description] : '');
    const quantity = Math.abs(decimal(value(row, 'quantity')));
    const price = currencyAmount(value(row, 'pricepershare'), currency);
    if (!type || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || !/^[A-Z]{3}$/.test(currency) || symbol.length > 60 ||
        (type !== 'Corporate Action' && !Number.isFinite(amount)) || (trade && (!symbol || !(quantity > 0)))) {
      skipped++;
      continue;
    }
    const fields = {accountLabel: revolutAccount, statementSlot: revolutAccount, description};
    if (currency === 'EUR') Object.assign(fields, {baseCurrency: 'EUR', fxRateToBase: 1});
    else if (baseCurrency && fx > 0) Object.assign(fields, {baseCurrency, fxRateToBase: 1 / fx});
    const debit = ['BUY', 'Withdrawal', 'Fee', 'Withholding Tax'].includes(type);
    const cash = debit ? -Math.abs(amount) : ['SELL', 'Deposit'].includes(type) ? Math.abs(amount) : amount;
    if (trade) {
      fields.tradePrice = price > 0 ? price : Math.abs(cash) / quantity;
      fields.netCash = cash;
    }
    out.push({broker: 'Revolut', date, type, symbol, quantity: Number.isFinite(quantity) ? quantity : '',
      amount: Number.isFinite(cash) ? cash : '', currency, fee: '', fields});
  }
  return {out, skipped};
}

function revolutCashBalances(records) {
  const balances = new Map();
  for (const record of records) {
    if (record.broker !== 'Revolut' || !Number.isFinite(n(record.amount))) continue;
    const account = ledgerAccountKey(record);
    const key = JSON.stringify([account, record.currency]);
    const latest = balances.get(key);
    const endingCash = (latest?.fields.endingCash || 0) + n(record.amount);
    const date = latest && latest.date > record.date ? latest.date : record.date;
    balances.set(key, {broker: record.broker, type: 'CashReportCurrency', date, currency: record.currency,
      fields: {accountLabel: ledgerAccount(record), endingCash: Math.abs(endingCash) < 1e-8 ? 0 : endingCash, estimated: true}});
  }
  return [...balances.values()];
}

function estimateRevolutNav(records, prices, rateAt) {
  const revolut = records.filter(record => record.broker === 'Revolut')
    .sort((left, right) => left.date.localeCompare(right.date));
  const nav = {};
  if (revolut[0]?.type !== 'Deposit' || revolut.some(record => record.type === 'Corporate Action')) return nav;

  const byDate = new Map();
  const symbols = new Set();
  const currencies = new Set();
  for (const record of revolut) {
    const date = day(record.date);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(record);
    if (record.type === 'BUY' || record.type === 'SELL') symbols.add(record.symbol);
    if (record.currency !== 'EUR') currencies.add('FX:' + record.currency);
  }
  const first = day(revolut[0].date), last = day(revolut[revolut.length - 1].date);
  const dates = new Set(byDate.keys());
  for (const series of [...symbols, ...currencies]) {
    for (const date of Object.keys(prices[series] || {})) {
      if (date >= first && date <= last) dates.add(date);
    }
  }
  const prior = new Date(first + 'T00:00:00Z');
  prior.setUTCDate(prior.getUTCDate() - 1);
  nav[prior.toISOString().slice(0, 10)] = 0;

  const cash = new Map();
  const positions = new Map();
  for (const date of [...dates].sort()) {
    for (const record of byDate.get(date) || []) {
      const {currency, symbol, type, fields} = record;
      cash.set(currency, (cash.get(currency) || 0) + n(record.amount));
      if (type !== 'BUY' && type !== 'SELL') continue;
      const key = currency + '|' + symbol;
      const units = (positions.get(key)?.units || 0) + (type === 'BUY' ? 1 : -1) * n(record.quantity);
      if (units < -1e-8) return {};
      if (units > 1e-8) positions.set(key, {currency, symbol, units, price: n(fields.tradePrice)});
      else positions.delete(key);
    }
    // Negative cash can indicate a missing opening balance or currency exchange.
    if ([...cash.values()].some(amount => amount < -.005)) return {};
    let total = 0;
    for (const [currency, amount] of cash) {
      if (Math.abs(amount) >= .005) total += amount * rateAt(currency, date);
    }
    for (const position of positions.values()) {
      const close = n(prices[position.symbol]?.[date]);
      if (close > 0) position.price = close;
      total += position.units * position.price * rateAt(position.currency, date);
    }
    nav[date] = total;
  }
  return nav;
}

function revolutTradeReturn(records, prices, rateAt, start, end) {
  const rows = records.filter(record => record.broker === 'Revolut' && day(record.date) <= end);
  const {positions, saleBasis} = reconstructPositions(rows, []);
  const opening = start ? reconstructPositions(rows.filter(record => day(record.date) <= start), []).positions : [];
  const assets = new Map();
  const actionSymbols = new Set(rows.filter(record => record.type === 'Corporate Action').map(record => record.symbol));
  const asset = (symbol, currency) => {
    const key = JSON.stringify([symbol, currency]);
    if (!assets.has(key)) assets.set(key, {pnl: 0, capital: 0, complete: !actionSymbols.has('') && !actionSymbols.has(symbol)});
    return assets.get(key);
  };
  const marketValue = (position, date) => {
    const series = prices[position.symbol] || {};
    const quoteDate = Object.keys(series).reduce((latest, day) => day <= date && day > latest ? day : latest, '');
    const quote = n(series[quoteDate]);
    const mark = quote > 0 && quoteDate.replace(/-/g, '') >= position.date ? quote : position.last;
    return position.units * mark * rateAt(position.c, date);
  };
  for (const position of opening) {
    const value = marketValue(position, start);
    const item = asset(position.symbol, position.c);
    item.capital += value;
    item.pnl -= value;
  }
  for (const position of positions) asset(position.symbol, position.c).pnl += marketValue(position, end);

  let incomeAndFees = 0;
  let cashEntries = 0;
  let incompleteCash = false;
  for (const record of rows) {
    const {symbol, currency, type, fields} = record;
    const trade = type === 'BUY' || type === 'SELL';
    // Without an opening lot, the sale proceeds cannot be measured as a gain.
    if (type === 'SELL' && !saleBasis.has(record)) asset(symbol, currency).complete = false;
    const date = day(record.date);
    if (date <= start || (!trade && !['Dividend', 'Interest', 'Withholding Tax', 'Fee'].includes(type))) continue;
    const direct = n(fields?.fxRateToBase);
    const baseRate = rateAt(fields?.baseCurrency || 'EUR', date);
    const rate = currency === 'EUR' ? 1 : direct > 0 && baseRate > 0 ? direct * baseRate : rateAt(currency, date);
    const cash = n(record.amount) * rate;
    if (trade) {
      const item = asset(symbol, currency);
      item.pnl += cash;
      if (type === 'BUY') item.capital -= cash;
    } else if (Number.isFinite(cash)) {
      incomeAndFees += cash;
      cashEntries++;
    } else {
      incompleteCash = true;
    }
  }
  const usable = [...assets.values()].filter(item => item.complete && Number.isFinite(item.pnl) && Number.isFinite(item.capital));
  const capital = sum(usable.map(item => item.capital));
  const pnl = usable.length || cashEntries ? sum(usable.map(item => item.pnl)) + incomeAndFees : NaN;
  return {pnl, ratio: capital > 0 ? pnl / capital : NaN, partial: incompleteCash || usable.length < assets.size};
}
