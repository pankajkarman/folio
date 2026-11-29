function createDemoPortfolio(asOf = new Date()) {
  const instruments = [
    // Symbol, opening price in EUR, daily drift, and sensitivity to the market.
    ['^GSPC', 3900, .00027, 1], ['SPY', 350, .00029, 1], ['VTI', 175, .00026, 1],
    ['QQQ', 260, .00044, 1.28], ['SMH', 105, .00054, 1.54], ['GLD', 155, .00019, .18],
    ['TLT', 95, -.00014, .28], ['EFA', 63, .00020, .84], ['ARKK', 53, -.00130, 1.35]
  ];
  const prices = Object.fromEntries(instruments.map(([symbol]) => [symbol, {}]));
  const marks = new Map(instruments.map(([symbol, price]) => [symbol, price]));
  const accounts = [
    {broker: 'IBKR', name: 'Demo Core', funding: 57000, purchases: [['SPY', 70], ['VTI', 55], ['TLT', 110], ['GLD', 40]]},
    {broker: 'eToro', name: 'Demo Growth', funding: 36500, purchases: [['QQQ', 64], ['SMH', 42], ['SPY', 14], ['EFA', 50], ['ARKK', 55]]}
  ].map(account => ({...account, cash: 0, holdings: new Map()}));
  const [core, growth] = accounts;
  const records = [];
  const round = value => Math.round(value * 100) / 100;
  const date = new Date(Date.UTC(asOf.getUTCFullYear() - 5, asOf.getUTCMonth() - 1, 1));
  let lastDate, monthKey;
  let month = -1, tradingDay = 0, seed = 42;

  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - .5;
  }

  function record(account, when, type, {symbol = '', quantity = '', amount = '', fee = '', fields = {}} = {}) {
    records.push({broker: account.broker, date: when, type, symbol, quantity, amount, currency: 'EUR', fee,
      fields: {accountLabel: account.name, baseCurrency: 'EUR', ...fields}});
  }

  function cashFlow(account, when, type, amount, symbol) {
    account.cash = round(account.cash + amount);
    record(account, when, type, {symbol, amount});
  }

  function trade(account, when, symbol, quantity) {
    const tradePrice = prices[symbol][when];
    const fee = account === core ? 1.25 : 1;
    const amount = round(-quantity * tradePrice - fee);
    const fields = {assetCategory: 'ETF', tradePrice, netCash: amount};
    const buying = quantity > 0;
    if (buying) account.holdings.set(symbol, {units: quantity, cost: -amount});
    else {
      const holding = account.holdings.get(symbol);
      const costBasis = round(-quantity * holding.cost / holding.units);
      fields.costBasis = costBasis;
      fields.fifoPnlRealizedInBase = round(amount - costBasis);
      holding.units += quantity;
      holding.cost = round(holding.cost - costBasis);
      if (!holding.units) account.holdings.delete(symbol);
    }
    account.cash = round(account.cash + amount);
    record(account, when, buying ? 'BUY' : 'SELL', {symbol, quantity, amount, fee, fields});
  }

  function postMonthlyActivity(when) {
    if (month === 0) {
      for (const account of accounts) {
        cashFlow(account, when, 'Deposit', account.funding);
        for (const [symbol, quantity] of account.purchases) trade(account, when, symbol, quantity);
      }
      return;
    }
    if (month % 4 === 1) cashFlow(core, when, 'Deposit', 950);
    if (month % 4 === 2) cashFlow(growth, when, 'Deposit', 625);
    if (month % 18 === 10) cashFlow(core, when, 'Withdrawal', -1550);
    if (month % 3 === 1) {
      for (const [symbol, perShare] of [['SPY', 1.52], ['VTI', .82], ['TLT', .61]]) {
        cashFlow(core, when, 'Dividend', round(perShare * core.holdings.get(symbol).units), symbol);
      }
    }
    if (month % 3 === 2) {
      cashFlow(growth, when, 'Dividend', round(.68 * growth.holdings.get('QQQ').units), 'QQQ');
      cashFlow(growth, when, 'Dividend', round(1.52 * growth.holdings.get('SPY').units), 'SPY');
      cashFlow(growth, when, 'Fee', -2.5);
    }
    if (month === 13) trade(growth, when, 'ARKK', -55);
    if (month === 34) trade(growth, when, 'EFA', -50);
    if (month % 12 === 7) trade(growth, when, 'QQQ', -2);
  }

  for (; date <= asOf; date.setUTCDate(date.getUTCDate() + 1)) {
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
    const when = date.toISOString().slice(0, 10);
    const market = .021 * noise() + .0018 * Math.sin(tradingDay / 21) + .0013 * Math.sin(tradingDay / 8);
    for (const [symbol, , drift, sensitivity] of instruments) {
      const mark = marks.get(symbol) * Math.exp(drift + market * sensitivity + .008 * noise());
      marks.set(symbol, mark);
      prices[symbol][when] = round(mark);
    }
    const key = when.slice(0, 7);
    if (monthKey !== key) {
      monthKey = key;
      month += 1;
      postMonthlyActivity(when);
    }
    for (const account of accounts) {
      const value = Array.from(account.holdings, ([symbol, holding]) => holding.units * prices[symbol][when]);
      const total = round(value.reduce((sum, amount) => sum + amount, account.cash));
      record(account, when, 'EquitySummaryByReportDateInBase', {fields: {total}});
    }
    lastDate = when;
    tradingDay += 1;
  }

  for (const account of accounts) {
    record(account, lastDate, 'CashReportCurrency', {fields: {endingCash: account.cash}});
    for (const [symbol, {units, cost}] of account.holdings) {
      record(account, lastDate, 'OpenPosition', {symbol, quantity: units,
        fields: {costBasisMoney: cost, positionValue: round(units * prices[symbol][lastDate])}});
    }
  }
  return {records, prices};
}
