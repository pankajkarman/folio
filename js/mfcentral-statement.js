const mfCentralBroker = 'MFCentral';
const defaultMfInrPerEuro = 101.6860;
const mfRateStorageKey = 'folio-mf-inr-per-euro-v1';
let mfInrPerEuro = defaultMfInrPerEuro;
try {
  const storedRate = Number(localStorage.getItem(mfRateStorageKey));
  if (Number.isFinite(storedRate) && storedRate > 0) mfInrPerEuro = storedRate;
} catch {}
const mfEuroPerInr = () => 1 / mfInrPerEuro;

async function parseMfCentralWorkbook(buffer) {
  const {sheets, sheetNames, date1904} = await readStatementWorkbook(buffer);
  return normalizeMfCentralSheets(sheets, date1904, sheetNames);
}

function mfCentralDate(value, date1904 = false) {
  if (typeof value === 'number') {
    if (!(value > 0 && value < 2957000) || (!date1904 && Math.floor(value) === 60)) return '';
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, value >= 61 ? 30 : 31);
    return new Date(epoch + Math.floor(value) * 86400000).toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  const local = text.match(/^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,9})[-/. ](\d{4})(?:\s.*)?$/);
  if (!iso && !local) return '';
  const [year, month, day] = iso ? iso.slice(1) : [local[3], local[2], local[1]];
  const names = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const monthNumber = Number(month) || names.indexOf(month.slice(0, 3).toLowerCase()) + 1;
  const date = new Date(Date.UTC(Number(year), monthNumber - 1, Number(day)));
  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === monthNumber - 1 && date.getUTCDate() === Number(day)
    ? date.toISOString().slice(0, 10) : '';
}

const mfCentralRejected = text => /\b(reject(?:ed)?|fail(?:ed)?|cancel(?:l?ed|l?ation)?|reversals?|reversed)\b/i.test(text);
const mfCentralWords = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const mfCentralSummaryRow = text => /^(?:grand\s+total|sub\s*total|total|(?:portfolio|holdings|amc|scheme)\s+total|total\s+(?:portfolio(?:\s+value)?|of\s+all\s+schemes|(?:invested|current)\s+value|investment|value)|opening\s+balance|closing\s+balance)(?:\s*(?:[:–-]|\().*|\s*)$/i.test(text);

function mfCentralFolio(account) {
  const number = /^Folio (.+?)(?: · |$)/i.exec(account)?.[1].replace(/\s/g, '').toUpperCase() || '';
  return /^\d+(?:\/\d+)?$/.test(number)
    ? number.replace(/\b0+(?=\d)/g, '').replace(/\/0$/, '') : number;
}

function mfCentralPositionIdentities(records) {
  const identities = new Map();
  const idsByName = new Map();
  const foliosByScheme = new Map();
  const fullFoliosByBase = new Map();
  for (const record of records) {
    if (record.broker !== mfCentralBroker || !/^(BUY|SELL|OpenPosition)$/.test(record.type)) continue;
    const name = norm(record.symbol);
    const id = record.fields?.isin || record.fields?.conid || '';
    const folio = mfCentralFolio(ledgerAccount(record));
    identities.set(record, {name, id, folio});
    if (!id || !name) continue;
    if (!idsByName.has(name)) idsByName.set(name, new Set());
    idsByName.get(name).add(id);
  }
  for (const identity of identities.values()) {
    const ids = [...(idsByName.get(identity.name) || [])];
    const isins = ids.filter(id => /^IN[A-Z0-9]{10}$/.test(id));
    if (!/^IN[A-Z0-9]{10}$/.test(identity.id) && isins.length === 1) identity.id = isins[0];
    if (!identity.id && ids.length === 1) identity.id = ids[0];
    identity.scheme = identity.id || identity.name;
    const [base, suffix] = identity.folio.split('/');
    if (!suffix || !/^\d+$/.test(base) || !/^\d+$/.test(suffix)) continue;
    const key = JSON.stringify([identity.scheme, base]);
    if (!fullFoliosByBase.has(key)) fullFoliosByBase.set(key, new Set());
    fullFoliosByBase.get(key).add(identity.folio);
  }
  for (const identity of identities.values()) {
    if (!identity.folio) continue;
    const matching = fullFoliosByBase.get(JSON.stringify([identity.scheme, identity.folio]));
    if (matching?.size === 1) identity.folio = matching.values().next().value;
    if (!foliosByScheme.has(identity.scheme)) foliosByScheme.set(identity.scheme, new Set());
    foliosByScheme.get(identity.scheme).add(identity.folio);
  }
  for (const identity of identities.values()) {
    const folios = foliosByScheme.get(identity.scheme);
    if (!identity.folio && folios?.size === 1) identity.folio = folios.values().next().value;
    identity.account = identity.folio ? `Folio ${identity.folio}` : 'MFCentral';
    identity.folios = folios;
  }
  return identities;
}

const mfCentralUnitTolerance = .0001;

function mfCentralOpeningUnits(record) {
  const balance = n(record.fields?.mfBalanceUnits);
  const units = Math.abs(n(record.quantity));
  if (!(balance >= 0) || !(units > 0) || !/^(BUY|SELL)$/.test(record.type)) return NaN;
  const opening = balance - (record.type === 'BUY' ? units : -units);
  return opening >= -mfCentralUnitTolerance ? Math.max(0, opening) : NaN;
}

function orderMfCentralTrades(records, identities) {
  if (!identities.size) return records;
  const groups = new Map();
  records.forEach((record, index) => {
    const identity = identities.get(record);
    if (!identity || !/^(BUY|SELL)$/.test(record.type)) return;
    const key = JSON.stringify([record.date, identity.account, identity.scheme]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  });
  const ordered = records.slice();
  const follows = (left, right) => Math.abs(n(records[left].fields?.mfBalanceUnits) -
    mfCentralOpeningUnits(records[right])) <= mfCentralUnitTolerance;
  for (const indices of groups.values()) {
    // Some statements list the last execution first when trades share a date.
    const forward = indices.every((index, offset) => !offset || follows(indices[offset - 1], index));
    if (forward) continue;
    const reverse = indices.every((index, offset) => !offset || follows(index, indices[offset - 1]));
    if (reverse) indices.forEach((slot, offset) => { ordered[slot] = records[indices[indices.length - 1 - offset]]; });
  }
  return ordered;
}

function mfCentralTradeKeys(records) {
  const keys = new Map();
  for (const [record, {folio, scheme}] of mfCentralPositionIdentities(records)) {
    const reference = String(record.fields?.transactionID || '').trim().toUpperCase();
    const units = Math.abs(Number(record.quantity));
    if ((record.type !== 'BUY' && record.type !== 'SELL') || !reference || !folio || !scheme || !(units > 0)) continue;
    keys.set(record, JSON.stringify([record.broker, record.date, record.type, record.currency, folio, scheme, reference, units]));
  }
  return keys;
}

function uniqueMfCentralTrades(records) {
  const keys = mfCentralTradeKeys(records);
  const seen = new Set();
  return records.filter(record => {
    const key = keys.get(record);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mfCentralSwitch(kind) {
  const marker = /\b(?:switch(?: ?over|ed)?|stp|systematic transfer(?: plan)?|lateral shift)(?: ?(in(?:ward)?|out(?:ward)?|purchase|redemption))?\b|\b(swi|swo)\b/.exec(kind);
  if (!marker) return '';
  const side = marker[1] || marker[2] || '';
  if (/^(in|purchase|swi)/.test(side)) return 'switch-in';
  if (/^(out|redemption|swo)/.test(side)) return 'switch-out';
  return 'switch';
}

function mfCentralTradeCashFlow(kind, buy) {
  if (mfCentralSwitch(kind)) return buy ? 'switch-in' : 'switch-out';
  if (/re ?invest|bonus|dividend sweep/.test(kind)) return '';
  if (/\b(?:purchases?|redemptions?|redeem(?:ed)?|sip|swp|systematic (?:investment|withdrawal)|subscriptions?|withdrawals?|top ?up|deposit|lump ?sum|maturity)\b/.test(kind)) {
    return buy ? 'deposit' : 'withdrawal';
  }
  return '';
}

function restoreMfCentralSwitch(record) {
  if (record.broker !== mfCentralBroker || !/^(BUY|SELL)$/.test(record.type)) return record;
  if (Number.isFinite(record.fields?.mfSignedUnits)) return record;
  const description = String(record.fields?.description ?? '');
  if (mfCentralRejected(description)) return record;
  const flow = description.split(' · ').reverse().map(label => mfCentralSwitch(mfCentralWords(label)))
    .find(side => side === 'switch-in' || side === 'switch-out');
  if (!flow) return record;
  const type = flow === 'switch-in' ? 'BUY' : 'SELL';
  if (record.type === type && record.fields.mfCashFlow === flow) return record;
  const sign = type === 'BUY' ? -1 : 1;
  const signed = value => value == null || value === '' || !Number.isFinite(Number(value)) ? value : sign * Math.abs(Number(value));
  return {...record, type, amount: signed(record.amount), fields: {...record.fields,
    mfCashFlow: flow, netCash: signed(record.fields.netCash)}};
}

function normalizeMfCentralSheets(sheets, date1904 = false, sheetNames = []) {
  const text = value => String(value ?? '').trim();
  const date = value => mfCentralDate(value, date1904);
  const amount = value => n(text(value).replace(/₹|\bINR\b|\bRs\.?|[\s,]/gi, '').replace(/−/g, '-').replace(/^\((.*)\)$/, '-$1'));
  const heading = value => norm(text(value).replace(/\(\s*(?:INR|Rs\.?|₹)\s*\)|\b(?:INR|Rs\.?)\s*$/gi, ''));
  const columns = {
    scheme: ['schemename', 'scheme', 'fundname', 'mutualfundschemename'], amc: ['amcname', 'amc', 'fundhouse', 'assetmanagementcompany'],
    folio: ['folionumber', 'foliono', 'folio'], isin: ['isin', 'isinno', 'isinnumber'], code: ['amficode', 'amfischemecode', 'schemecode'],
    date: ['transactiondate', 'txndate', 'trandate', 'tradedate', 'date'],
    type: ['transactiontype', 'txntype', 'transactionnature', 'type'],
    description: ['transactiondescription', 'txndescription', 'description', 'transactionparticulars', 'particulars', 'narration', 'remarks'],
    amount: ['transactionamount', 'txnamount', 'amount', 'netamount'], units: ['transactionunits', 'unitstransacted', 'units', 'unit', 'quantity'],
    balance: ['balanceunits', 'unitbalance', 'unitsbalance', 'runningbalanceunits', 'runningunitbalance', 'closingunits', 'closingunitbalance', 'closingbalanceunits', 'posttransactionunitbalance'],
    heldUnits: ['unitsheld', 'holdingunits', 'unitsholding', 'currentunits', 'totalunits', 'outstandingunits', 'numberofunits', 'noofunits'],
    nav: ['nav', 'applicablenav', 'purchasenav', 'price', 'currentnav', 'navperunit', 'latestnav'],
    cost: ['investedvalue', 'amountinvested', 'costvalue', 'purchasevalue', 'investedamount', 'buyvalue', 'costofinvestment', 'investmentvalue', 'investmentamount', 'totalinvestment', 'totalinvestedvalue'],
    value: ['currentvalue', 'currentnavvalue', 'marketvalue', 'valuation', 'presentvalue', 'currentmarketvalue', 'totalcurrentvalue', 'marketvaluation', 'mktvalue'],
    pnl: ['returns', 'totalreturns', 'profitloss', 'gainloss', 'unrealizedpnl', 'unrealisedpnl'],
    asOf: ['navdate', 'valuationdate', 'asondate', 'asofdate', 'snapshotdate', 'statementdate', 'ason', 'asof', 'date'],
    reference: ['transactionreference', 'transactionid', 'transactionnumber', 'transactionno', 'txnno', 'reference'],
    charges: ['transactioncharges', 'charges', 'transactionfee', 'fee'],
    rate: ['eurperinr', 'inrtoeur'],
  };
  const transactions = [], holdings = [];
  let skipped = 0, statementEnd = '', foundTransactionDetails = false;
  const isTransactionDetails = name => /^(?:mf|mutualfund)?transactiondetails?(?:part\d+)?$/.test(norm(name));
  const isPortfolioDetails = name => /^(?:mf|mutualfund)?portfoliodetails?(?:part\d+)?$/.test(norm(name));
  const hasTransactionDetails = sheetNames.some(isTransactionDetails);
  const hasPortfolioDetails = sheetNames.some(isPortfolioDetails);
  const latestDate = (a, b) => a > b ? a : b;
  const account = row => row.folio ? `Folio ${row.folio}${row.amc ? ' · ' + row.amc : ''}` : 'MFCentral';
  const makeRecord = (row, date, type, quantity, amount, fields = {}, fee = '') => ({
    broker: mfCentralBroker, date, type, symbol: row.symbol, quantity: Number.isFinite(quantity) ? quantity : '',
    amount: Number.isFinite(amount) ? amount : '', currency: 'INR', fee,
    fields: {accountLabel: account(row), assetCategory: 'Mutual Fund', conid: row.isin || row.code || '',
      isin: row.isin, priceSeries: row.isin || row.code || '', ...fields,
      ...(row.rate > 0 ? {baseCurrency: 'EUR', fxRateToBase: row.rate} : {})}
  });
  for (const [sheetIndex, sheet] of sheets.entries()) {
    const transactionSheet = !hasTransactionDetails || isTransactionDetails(sheetNames[sheetIndex]);
    const namedPortfolioDetails = isPortfolioDetails(sheetNames[sheetIndex]);
    let layout, asOf = '', context = {};
    for (const row of sheet) {
      const labels = row.map(heading);
      const find = keys => keys.map(key => labels.indexOf(key)).find(index => index >= 0) ?? -1;
      const scheme = find(columns.scheme);
      const transactionType = find(columns.type) >= 0 || find(columns.description) >= 0;
      const dateColumn = find(columns.date), value = find(columns.value);
      const holdingsHeader = scheme >= 0 && (find(columns.units) >= 0 || find(columns.balance) >= 0 || find(columns.heldUnits) >= 0)
        && (find(columns.cost) >= 0 || value >= 0 || (dateColumn < 0 && !transactionType));
      const looksLikeTransactions = scheme >= 0 && dateColumn >= 0 && find(columns.units) >= 0 && find(columns.nav) >= 0
        && (transactionType || !holdingsHeader || hasTransactionDetails && transactionSheet);
      const transactionHeader = transactionSheet && looksLikeTransactions;
      if (looksLikeTransactions && !transactionSheet && (!holdingsHeader || labels[dateColumn] !== 'date')) {
        layout = undefined;
        continue;
      }
      if (transactionHeader || holdingsHeader) {
        if (transactionHeader) foundTransactionDetails = true;
        // The CAS also comes in Excel formats that don't preserve worksheet names.
        const portfolioDetails = namedPortfolioDetails || (!hasPortfolioDetails &&
          ['schemename', 'amcname', 'category', 'foliono', 'investedvalue', 'currentvalue', 'returns', 'units']
            .every(label => labels.includes(label)));
        layout = {kind: transactionHeader ? 'transactions' : 'holdings', indices: Object.fromEntries(
          Object.entries(columns).map(([key, aliases]) => [key, find(aliases)])), portfolioDetails};
        context = {};
        continue;
      }
      if (!layout) {
        const headingText = row.map(text).join(' ').trim();
        const period = headingText.match(/(\d{1,2}[-/](?:\d{1,2}|[A-Za-z]{3})[-/]\d{4})\s+(?:to|through|–|-)\s+(\d{1,2}[-/](?:\d{1,2}|[A-Za-z]{3})[-/]\d{4})/i);
        if (period) statementEnd = latestDate(statementEnd, date(period[2]));
        const explicit = headingText.match(/(?:as\s+(?:on|of)|valuation date|nav date|statement date)\s*[:–-]?\s*(.+)$/i);
        if (explicit) asOf = date(explicit[1]) || date(row.find(cell => typeof cell === 'number')) || asOf;
        continue;
      }
      const get = key => row[layout.indices[key]];
      const name = text(get('scheme'));
      const statedFolio = text(get('folio'));
      if (mfCentralSummaryRow(name)) { context = {}; continue; }
      if (layout.kind === 'holdings' && layout.portfolioDetails && !name && !statedFolio) continue;
      const symbol = (name || context.symbol || '').slice(0, 200);
      if (!symbol) continue;
      const newScheme = name && norm(name) !== norm(context.symbol);
      const amc = text(get('amc') || context.amc).slice(0, 100);
      const folio = statedFolio || (layout.kind === 'transactions' && !newScheme ? context.folio : '') || '';
      const details = {
        symbol, amc, folio: folio.replace(/\s*\/\s*/g, '/').slice(0, 60),
        isin: text(get('isin') || (!newScheme ? context.isin : '')).toUpperCase().match(/^IN[A-Z0-9]{10}$/)?.[0] || '',
        code: text(get('code') || (!newScheme ? context.code : '')).toUpperCase().match(/^[A-Z0-9_-]{1,24}$/)?.[0] || '',
        rate: amount(get('rate'))
      };
      context = details;
      if (layout.kind === 'holdings') {
        const closingUnits = amount(get('balance'));
        const heldUnits = amount(get('heldUnits'));
        const units = Number.isFinite(closingUnits) ? closingUnits : Number.isFinite(heldUnits) ? heldUnits : amount(get('units'));
        if (units >= 0) holdings.push({...details, units, portfolioDetails: layout.portfolioDetails, date: date(get('asOf')) || asOf,
          nav: amount(get('nav')), cost: amount(get('cost')), value: amount(get('value')), pnl: amount(get('pnl'))});
        continue;
      }
      const when = date(get('date'));
      if (!when) { if (text(get('date'))) skipped++; continue; }
      const nav = amount(get('nav'));
      if (nav === 0) { skipped++; continue; }
      const signedUnits = amount(get('units'));
      if (!Number.isFinite(signedUnits) || signedUnits === 0) { skipped++; continue; }

      const buy = signedUnits > 0;
      const type = buy ? 'BUY' : 'SELL';
      const units = Math.abs(signedUnits);
      const typeLabel = text(get('type')), descriptionLabel = text(get('description'));
      const description = [...new Set([typeLabel, descriptionLabel].filter(Boolean))].join(' · ').slice(0, 180);
      const flow = mfCentralTradeCashFlow(mfCentralWords(`${typeLabel} ${descriptionLabel}`), buy);
      const statedAmount = amount(get('amount'));
      const cash = Number.isFinite(statedAmount) ? Math.abs(statedAmount) : nav > 0 ? nav * units : NaN;
      const signedCash = buy ? -cash : cash;
      const fields = {description, mfSignedUnits: signedUnits};
      const balance = amount(get('balance'));
      if (Number.isFinite(balance) && balance >= 0) fields.mfBalanceUnits = balance;
      const reference = text(get('reference')).slice(0, 80);
      if (reference) fields.transactionID = reference;
      const price = nav > 0 ? nav : cash / units;
      if (Number.isFinite(price)) fields.tradePrice = price;
      if (Number.isFinite(signedCash)) fields.netCash = signedCash;
      if (flow) fields.mfCashFlow = flow;
      const charges = amount(get('charges'));
      transactions.push({details, record: makeRecord(details, when, type, units, signedCash, fields, charges > 0 ? charges : '')});
    }
  }

  const positions = new Map();
  const accountsByName = new Map();
  const accountsById = new Map();
  const opening = [];
  transactions.sort((a, b) => a.record.date.localeCompare(b.record.date));
  const uniqueTrades = uniqueMfCentralTrades(transactions.map(({record}) => record));
  const tradeIdentities = mfCentralPositionIdentities(uniqueTrades);
  const tradeRecords = orderMfCentralTrades(uniqueTrades, tradeIdentities);
  const detailsByTrade = new Map(transactions.map(({record, details}) => [record, details]));
  for (const record of tradeRecords) {
    const details = detailsByTrade.get(record);
    const {account: owner, scheme, name, id} = tradeIdentities.get(record);
    const key = JSON.stringify([owner, scheme]);
    const delta = record.fields.mfSignedUnits;
    const openingUnits = mfCentralOpeningUnits(record);
    if (!positions.has(key)) {
      if (openingUnits > mfCentralUnitTolerance) {
        const previous = new Date(record.date + 'T00:00:00Z');
        previous.setUTCDate(previous.getUTCDate() - 1);
        opening.push(makeRecord(details, previous.toISOString().slice(0, 10), 'OpenPosition', openingUnits, NaN,
          {partialSnapshot: true, periodBoundary: true}));
      }
      if (!accountsByName.has(name)) accountsByName.set(name, []);
      accountsByName.get(name).push(key);
      if (id) {
        if (!accountsById.has(id)) accountsById.set(id, []);
        accountsById.get(id).push(key);
      }
    }
    const units = Number.isFinite(openingUnits) ? record.fields.mfBalanceUnits : (positions.get(key)?.units || 0) + delta;
    positions.set(key, {details, id, units});
  }

  const snapshots = [];
  const lastTransaction = tradeRecords.length ? tradeRecords[tradeRecords.length - 1].date : '';
  const holdingDate = holding => holding.date || (holding.portfolioDetails ? latestDate(statementEnd, lastTransaction)
    : statementEnd || lastTransaction) || '1900-01-01';
  const portfolioRows = holdings.filter(holding => holding.portfolioDetails);
  const portfolioDates = new Set(portfolioRows.map(holdingDate));
  const completeDate = portfolioDates.size === 1
    ? portfolioDates.values().next().value : '';
  for (const holding of holdings) {
    const id = holding.isin || holding.code;
    const keys = accountsById.get(id) || accountsByName.get(norm(holding.symbol)) || [];
    const matches = holding.folio ? [] : keys.map(key => positions.get(key))
      .filter(position => !id || !position.id || /^IN/.test(id) !== /^IN/.test(position.id) || position.id === id);
    const eligible = matches.filter(position => position.units > .0001);
    const splitMatches = !holding.portfolioDetails && eligible.length > 1 &&
      Math.abs(sum(eligible.map(position => position.units)) - holding.units) < .001;
    if (!holding.portfolioDetails && eligible.length > 1 && !splitMatches) { skipped++; continue; }
    const perFolio = splitMatches ? eligible.map(({details, units}) => ({...holding, ...details, units,
      value: holding.value * units / holding.units, cost: NaN, pnl: NaN}))
      : eligible.length === 1 ? [{...holding, ...eligible[0].details}] : matches.length === 1 ? [{...holding, ...matches[0].details}] : [holding];
    for (const row of perFolio) {
      const when = holdingDate(row);
      const fields = {partialSnapshot: !row.portfolioDetails || when !== completeDate || !row.folio, periodBoundary: !row.date,
        mfAggregateSnapshot: splitMatches};
      if (row.portfolioDetails) {
        fields.mfPortfolioDetails = true;
        if (when === completeDate) fields.mfPortfolioCutoff = true;
        if (Number.isFinite(row.pnl)) fields.fifoPnlUnrealized = row.pnl;
      }
      const value = Number.isFinite(row.value) ? row.value : row.nav > 0 ? row.nav * row.units : row.cost + row.pnl;
      if (Number.isFinite(value)) fields.positionValue = value;
      if (Number.isFinite(row.cost)) fields.costBasisMoney = row.cost;
      snapshots.push(makeRecord(row, when, 'OpenPosition', row.units, value, fields));
    }
  }
  const out = [...opening, ...tradeRecords, ...snapshots];
  if (!out.length && !foundTransactionDetails) throw new Error('No MFCentral records found. Use the Excel CAS with Scheme Name and Units in holdings, or Scheme Name, Transaction Date, Units and NAV in transactions.');
  return {out, skipped};
}

function mfCentralCapitalFlows(records, scope, rateAt) {
  const flows = [], unresolvedDates = [];
  for (const record of records) {
    if (record.broker !== mfCentralBroker || (scope && ledgerAccountKey(record) !== scope)) continue;
    const {mfCashFlow, description, fxRateToBase} = record.fields || {};
    // A switch belongs to the trade ledger even if the other leg is absent or settles later.
    if (mfCashFlow === 'switch-in' || mfCashFlow === 'switch-out') continue;
    const trade = record.type === 'BUY' || record.type === 'SELL';
    const flow = trade ? mfCentralTradeCashFlow(mfCentralWords(description), record.type === 'BUY') : mfCashFlow;
    if (flow !== 'deposit' && flow !== 'withdrawal' && flow !== 'distribution') continue;
    const date = day(record.date);
    const rate = n(fxRateToBase) || rateAt('INR', date);
    const amount = Math.abs(n(record.amount));
    if (rate > 0 && Number.isFinite(amount)) flows.push({date, amount: (flow === 'deposit' ? amount : -amount) * rate});
    else unresolvedDates.push(date);
  }
  return {flows, unresolvedDates};
}
