(() => {
  const seriesDates = new WeakMap();
  const dateAtOrBefore = (series, date) => {
    if (!series || typeof series !== 'object') return;
    if (!seriesDates.has(series)) seriesDates.set(series, Object.keys(series).sort());
    const dates = seriesDates.get(series);
    let low = 0;
    let high = dates.length - 1;
    let match = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (dates[middle] <= date) { match = middle; low = middle + 1; }
      else high = middle - 1;
    }
    return dates[match];
  };
  const valueAtOrBefore = (series, date) => n(series?.[dateAtOrBefore(series, date)]);

  const historyValueAt = (entries, date) => {
    let low = 0;
    let high = entries.length - 1;
    let match = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (entries[middle][0] <= date) { match = middle; low = middle + 1; }
      else high = middle - 1;
    }
    return match >= 0 ? entries[match][1] : NaN;
  };

  const cleanAccount = value => String(value || '').trim().replace(/^[-–—]+|[-–—]+$/g, '').trim();
  const sameAccount = (left, right) => left.toLowerCase() === right.toLowerCase();
  const accountReference = (record, value) => {
    const label = cleanAccount(value);
    return record.broker === 'IBKR' ? label.match(/\bU\d+\b/i)?.[0] || label : label;
  };
  const transferDate = record => day(record.fields?.date || record.date);
  const movement = record => {
    const fields = record.fields || {};
    const tradeTransfer = record.type === 'TradeTransfer';
    const explicit = tradeTransfer || /^transfer$/i.test(record.type);
    const text = `${record.type} ${fields.description || ''}`;
    const cashActivity = /deposit|withdrawal/i.test(record.type);
    const described = text.match(/\btransfer\s+from\s+(.+?)\s+to\s+(.+)$/i);
    const oneSided = text.match(/\btransfer\s+(from|to)\s+(.+)$/i);
    if (!explicit && !/transfer|journal|position move|delivery/i.test(record.type) && !cashActivity) return null;
    const quantity = n(record.quantity || fields.quantity || fields.position);
    const cash = !tradeTransfer && (cashActivity || String(fields.assetCategory).toUpperCase() === 'CASH' ||
      (!fields.assetCategory && !quantity && (Number.isFinite(n(record.amount || fields.amount)) ||
        Math.abs(n(fields.cashTransfer)) > 0 || /^(cash)?$/i.test(holdingSymbol(record)))));
    const direction = String(fields.direction || '').trim().toUpperCase();
    const owner = ledgerAccount(record);
    const internalTransfer = /\binternal\b/i.test(`${text} ${fields.type || fields.transactionType || ''}`) || !!described;
    const source = accountReference(record, described?.[1]);
    const destination = accountReference(record, described?.[2]);
    const executionSide = String(fields.deliveredReceived || '').trim().toUpperCase();
    let side = /^(DELIVERED|D)$/.test(executionSide) ? 'OUT' : /^(RECEIVED|R)$/.test(executionSide) ? 'IN' : '';
    if (!side && /^(OUT|OUTBOUND|TO)$/.test(direction)) side = 'OUT';
    if (!side && /^(IN|INBOUND|FROM)$/.test(direction)) side = 'IN';
    if (!side && described) {
      if (sameAccount(accountReference(record, owner), source)) side = 'OUT';
      else if (sameAccount(accountReference(record, owner), destination)) side = 'IN';
    }
    if (!side && !described && oneSided) side = oneSided[1].toLowerCase() === 'to' ? 'OUT' : 'IN';
    const deposit = /deposit/i.test(record.type);
    const withdrawal = /withdrawal/i.test(record.type);
    if (!side && (withdrawal && !deposit || /\b(out|outgoing|delivered)\b/i.test(text))) side = 'OUT';
    if (!side && (deposit && !withdrawal || /\b(in|incoming|received)\b/i.test(text))) side = 'IN';
    const signed = cash ? n(fields.cashTransfer || record.amount || fields.amount)
      : quantity || n(fields.positionAmountInBase || fields.positionAmount || record.amount);
    if (!side) side = signed < 0 ? 'OUT' : 'IN';
    const structuredContra = accountReference(record, fields.account || fields.transferAccount || fields.brokerAccount);
    const describedContra = described ? (side === 'OUT' ? destination : source) : accountReference(record, oneSided?.[2]);
    const contra = structuredContra || describedContra;
    // Broker account identity wins over a human-readable label in a description.
    // Some old Transfer imports used the contra account as their only account label.
    const legacyContraLabel = record.type === 'Transfer' && !fields.accountId && structuredContra && sameAccount(owner, structuredContra);
    const describedOwner = side === 'OUT' ? source : destination;
    const account = legacyContraLabel && describedOwner ? describedOwner : owner;
    const other = sameAccount(contra, accountReference(record, account)) ? '' : contra;
    const date = (cashActivity || tradeTransfer) && fields.reportDate ? day(fields.reportDate) : transferDate(record);
    return {record, date, account, contra: other, side,
      cash, cashActivity, quantity: Math.abs(quantity), explicit, tradeTransfer, internal: internalTransfer};
  };

  const rateLookup = records => {
    const cache = typeof portfolioRenderCache === 'undefined' ? null : portfolioRenderCache;
    if (cache?.rates?.records === records) return cache.rates.lookup;
    const prices = portfolioPrices();
    const history = new Map();
    records.forEach(record => {
      const currency = String(record.currency || record.fields?.fromCurrency || '').toUpperCase();
      let rate = n(record.fields?.fxRateToBase);
      if (record.fields?.baseCurrency && record.fields.baseCurrency !== 'EUR') rate = NaN;
      if (record.type === 'ConversionRate' && record.fields?.toCurrency === 'EUR') rate = n(record.fields?.rate);
      if (!currency || !(rate > 0)) return;
      if (!history.has(currency)) history.set(currency, []);
      history.get(currency).push([day(record.date), rate]);
    });
    for (const entries of history.values()) entries.sort((a, b) => a[0].localeCompare(b[0]));
    const lookup = (currency, date) => {
      currency = String(currency || '').toUpperCase();
      if (currency === 'EUR') return 1;
      const uploadedRate = valueAtOrBefore(prices[`FX:${currency}`], date);
      if (uploadedRate > 0) return uploadedRate;
      const reportedRate = historyValueAt(history.get(currency) || [], date);
      return reportedRate > 0 ? reportedRate : currency === 'INR' ? mfEuroPerInr() : NaN;
    };
    if (cache) cache.rates = {records, lookup};
    return lookup;
  };

  const transferValue = (leg, rateAt) => {
    const {record, date, cash, quantity, explicit} = leg;
    const fields = record.fields || {};
    const currency = String(record.currency || '').toUpperCase();
    const base = String(fields.baseCurrency || 'EUR').toUpperCase();
    const baseValue = Math.abs(n(fields.positionAmountInBase));
    if (!cash && baseValue > 0) {
      const rate = rateAt(base, date);
      if (rate > 0) return baseValue * rate;
    }
    const directRate = n(fields.fxRateToBase);
    const toBase = rateAt(base, date);
    const rate = currency === 'EUR' ? 1 : directRate > 0 && toBase > 0 ? directRate * toBase : rateAt(currency, date);
    let value = cash ? Math.abs(n(fields.cashTransfer)) : Math.abs(n(fields.positionAmount));
    if (!(value > 0) && cash) value = Math.abs(n(record.amount || fields.amount));
    if (!(value > 0) && !cash) {
      const multiplier = n(fields.multiplier) > 0 ? n(fields.multiplier) : 1;
      const transferPrice = n(fields.transferPrice || fields.closePrice || fields.tradePrice);
      const price = transferPrice > 0 ? transferPrice : valueAtOrBefore(portfolioPrices()[holdingSymbol(record)], date);
      value = price * quantity * multiplier;
      if (leg.tradeTransfer && !(value > 0)) {
        const reported = Math.abs(n(fields.netTradeMoneyInBase));
        if (reported > 0 && toBase > 0) return reported * toBase;
        value = Math.abs(n(fields.netTradeMoney || fields.tradeMoney));
      }
      if (!(value > 0) && !explicit) value = Math.abs(n(record.amount));
    }
    return (cash ? value >= 0 : value > 0) && rate > 0 ? value * rate : NaN;
  };

  const reportedTransfers = records => {
    const cache = typeof portfolioRenderCache === 'undefined' ? null : portfolioRenderCache;
    if (cache?.transfers?.records === records) return cache.transfers.result;
    const knownAccounts = new Map(records.map(record => [
      `${record.broker}|${accountReference(record, ledgerAccount(record))}`.toLowerCase(), ledgerAccount(record)
    ]));
    const seen = new Set();
    const allLegs = records.map(movement).filter(leg => {
      if (!leg) return false;
      const id = leg.record.fields?.transactionID;
      if (!id || id === '0') return true;
      const key = JSON.stringify([ledgerAccountKey(leg.record), id, leg.side, leg.explicit]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const accountKey = (leg, account = leg.account) => leg.record.broker + '|' + account;
    const ownerKey = leg => accountKey(leg).toLowerCase();
    const known = (leg, account) => knownAccounts.get(accountKey(leg, accountReference(leg.record, account)).toLowerCase());
    for (const leg of allLegs) {
      leg.account = known(leg, leg.account) || leg.account;
      leg.contra = known(leg, leg.contra) || leg.contra;
    }

    const rateAt = rateLookup(records);
    const size = leg => leg.cash ? Math.abs(n(leg.record.fields?.cashTransfer || leg.record.amount)) : leg.quantity;
    const contract = leg => String(leg.record.fields?.conid || '');
    const sameInstrument = (left, right) => left.cash === right.cash && left.record.currency === right.record.currency &&
      (left.cash || (contract(left) && contract(right) ? contract(left) === contract(right) : holdingSymbol(left.record) === holdingSymbol(right.record)));
    // The same movement can appear in Transfers and in a second Flex section.
    // Match same-account, same-side reports one-for-one.
    const duplicates = new Set();
    for (const leg of allLegs) {
      if (leg.record.type !== 'Transfer') continue;
      const match = allLegs.find(other => (leg.cash ? other.cashActivity : other.tradeTransfer) && !duplicates.has(other) &&
        ownerKey(leg) === ownerKey(other) && leg.side === other.side && leg.date === other.date &&
        sameInstrument(leg, other) && Math.abs(size(leg) - size(other)) < (leg.cash ? .005 : 1e-8));
      if (match) {
        duplicates.add(match);
        leg.duplicate = match;
        if (!leg.contra) leg.contra = match.contra;
      }
    }
    const legs = allLegs.filter(leg => !duplicates.has(leg));
    const compatible = (left, right) => {
      if (left.side === right.side || ownerKey(left) === ownerKey(right) || !sameInstrument(left, right)) return false;
      if (left.contra && !sameAccount(left.contra, right.account)) return false;
      if (right.contra && !sameAccount(right.contra, left.account)) return false;
      const namedPair = left.contra && right.contra || left.contra && right.cashActivity || right.contra && left.cashActivity;
      if ((left.explicit || right.explicit) && !namedPair && !(left.internal && right.internal)) return false;
      const sameDate = left.date === right.date;
      const sameReference = left.record.fields?.transactionID && left.record.fields.transactionID === right.record.fields?.transactionID;
      const dayGap = Math.abs(Date.parse(left.date) - Date.parse(right.date)) / 86400000;
      return (sameDate || (dayGap <= 5 && (sameReference || left.contra && right.contra))) &&
        Math.abs(size(left) - size(right)) < (left.cash ? .005 : 1e-8);
    };
    const reportedValue = item => {
      const value = transferValue(item, rateAt);
      return value > 0 || !item.duplicate ? value : transferValue(item.duplicate, rateAt);
    };

    const consumed = new Set();
    const transfers = [];
    for (const [index, leg] of legs.entries()) {
      if (consumed.has(leg)) continue;
      const matches = legs.slice(index + 1).filter(other => !consumed.has(other) && compatible(leg, other));
      const match = matches.find(other => leg.date === other.date) || (matches.length === 1 ? matches[0] : null);
      const amount = reportedValue(leg);
      leg.value = amount;
      const pair = [leg];
      if (match) {
        consumed.add(match);
        const matchValue = reportedValue(match);
        match.value = Number.isFinite(matchValue) ? matchValue : amount;
        if (!Number.isFinite(leg.value)) leg.value = matchValue;
        pair.push(match);
      } else if (leg.contra && !sameAccount(leg.account, leg.contra)) {
        pair.push({...leg, account: leg.contra, side: leg.side === 'OUT' ? 'IN' : 'OUT', synthetic: true});
      }
      pair.forEach(item => {
        item.inLedger = !!known(item, item.account);
        item.pairId = transfers.length + 1;
      });
      transfers.push(pair);
    }
    if (cache) cache.transfers = {records, result: transfers};
    return transfers;
  };

  const analyze = (records, options = {}) => {
    const requested = options.account || accountScopes.get(records)?.account;
    const scope = requested === 'all' ? undefined : requested;
    records = fullLedger(records);
    const {flows: external, unresolvedDates: unresolved} = records.some(record => record.broker === mfCentralBroker)
      ? mfCentralCapitalFlows(records, scope, rateLookup(records)) : {flows: [], unresolvedDates: []};
    let internalTransferLegs = 0;
    for (const pair of reportedTransfers(records)) {
      const inLedger = pair.filter(leg => leg.inLedger);
      if (!scope && inLedger.length === 2 && inLedger[0].date === inLedger[1].date) {
        internalTransferLegs += 2;
        continue;
      }
      // When the accounts post on different dates, reflect capital in transit
      // between those dates. Both entries cancel over the complete move.
      const transitValue = !scope && inLedger.length === 2 ? inLedger.find(leg => leg.side === 'OUT').value : undefined;
      for (const leg of pair) {
        if (scope ? !sameAccount(portfolioAccountKey(leg.record.broker, leg.account), scope) : !leg.inLedger) continue;
        const value = transitValue ?? leg.value;
        if (Number.isFinite(value)) external.push({date: leg.date, amount: leg.side === 'OUT' ? -value : value});
        else unresolved.push(leg.date);
      }
    }
    return {twrFlows: external, externalFlows: external, internalTransferLegs, unresolvedTransfers: unresolved.length, unresolvedDates: unresolved};
  };

  const monthlyAmounts = (addEntries, emptyMonth) => {
    const months = new Map();
    const recordMonth = (date, amount) => {
      const month = date.slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
      months.set(month, (months.get(month) ?? 0) + amount);
    };
    addEntries(recordMonth);
    const years = [...new Set([...months.keys()].map(month => month.slice(0, 4)))].sort().reverse();
    return years.map(year => {
      const amounts = Array.from({length: 12}, (_, month) =>
        months.get(`${year}-${String(month + 1).padStart(2, '0')}`) ?? emptyMonth);
      return {year, amounts, yearTotal: sum(amounts.filter(amount => amount !== undefined))};
    });
  };

  const monthlyNetCashFlows = (records, analysis) => monthlyAmounts(recordMonth => {
    records.forEach(record => {
      if (!record.fields?.periodBoundary) recordMonth(day(record.date), 0);
    });
    analysis.externalFlows.forEach(flow => recordMonth(flow.date, flow.amount));
    analysis.unresolvedDates.forEach(date => recordMonth(date, NaN));
  });

  const realizedBrokers = new Set(['IBKR', 'Revolut', 'eToro', 'MFCentral']);
  const realizedSale = record => /^(sell\b|position closed\b|close position\b)/i.test(record.type) ||
    (record.broker === 'IBKR' && /^buy$/i.test(record.type) && /(?:^|[;,])C(?:$|[;,])/i.test(record.fields?.openCloseIndicator));
  const realizedSalePnl = (record, inventory, rateAt) => {
    const fields = record.fields || {};
    const reportedEur = n(fields.fifoPnlRealizedInBase);
    if (Number.isFinite(reportedEur)) return reportedEur;
    const date = day(record.date);
    const direct = n(fields.fxRateToBase);
    const baseRate = rateAt(fields.baseCurrency || 'EUR', date);
    const rate = record.currency === 'EUR' ? 1 : direct > 0 && baseRate > 0 ? direct * baseRate : rateAt(record.currency, date);
    if (!(rate > 0)) return NaN;
    const reported = n(fields.fifoPnlRealized);
    if (Number.isFinite(reported)) return reported * rate;
    const shortClose = /^buy$/i.test(record.type);
    // Some eToro CSVs label the realized gain itself as the closing amount.
    if (!/^(buy|sell)$/i.test(record.type) && !fields.netCash) return NaN;
    let proceeds = n(fields.netCash);
    if (!Number.isFinite(proceeds)) proceeds = Math.abs(n(record.amount));
    if (!Number.isFinite(proceeds)) {
      const fee = !fields.ibCommissionCurrency || fields.ibCommissionCurrency === record.currency ? n(record.fee) : NaN;
      proceeds = Math.abs(n(record.quantity)) * n(fields.tradePrice) * (n(fields.multiplier) || 1)
        + (shortClose ? 1 : -1) * (Math.abs(fee) || 0);
    }
    if (record.broker === 'Revolut') return proceeds * rate - inventory.saleBasisInBase.get(record);
    const statedCost = n(fields.costBasis);
    const cost = Number.isFinite(statedCost) ? Math.abs(statedCost) : inventory.saleBasis.get(record);
    return (shortClose ? cost - Math.abs(proceeds) : proceeds - cost) * rate;
  };

  const monthlyRealizedPnl = (records, inventory, from = '', to = '9999-12-31', brokers = realizedBrokers) => {
    const rateAt = rateLookup(fullLedger(records));
    const accountsByMonth = new Map();
    const rows = monthlyAmounts(recordMonth => {
      for (const record of records) {
        if (!brokers.has(record.broker) || record.fields?.periodBoundary) continue;
        const date = day(record.date);
        if (date < from || date > to) continue;
        const pnl = realizedSale(record) ? realizedSalePnl(record, inventory, rateAt) : 0;
        const amount = Number.isFinite(pnl) ? pnl : 0;
        recordMonth(date, amount);
        if (record.broker === 'IBKR' && amount) {
          const month = date.slice(0, 7);
          if (!accountsByMonth.has(month)) accountsByMonth.set(month, new Map());
          const accounts = accountsByMonth.get(month);
          const account = ledgerAccountKey(record);
          accounts.set(account, (accounts.get(account) || 0) + amount);
        }
      }
    }, 0);
    return rows.map(row => ({...row, accounts: row.amounts.map((_, month) =>
      accountsByMonth.get(`${row.year}-${String(month + 1).padStart(2, '0')}`))}));
  };

  const ibkrStockTradeCash = (record, date, rateAt) => {
    const fields = record.fields || {};
    const direct = n(fields.fxRateToBase);
    const baseRate = rateAt(fields.baseCurrency || 'EUR', date);
    const rate = direct > 0 && baseRate > 0 ? direct * baseRate : rateAt(record.currency, date);
    const net = n(fields.netCash);
    if (Number.isFinite(net)) return net * rate;
    const proceeds = n(fields.proceeds);
    const gross = Number.isFinite(proceeds) ? Math.abs(proceeds)
      : Math.abs(n(record.quantity)) * n(fields.tradePrice) * (n(fields.multiplier) || 1);
    const fee = Math.abs(n(record.fee)) || 0;
    const commissionCurrency = fields.ibCommissionCurrency || record.currency;
    const commission = fee ? fee * (commissionCurrency === record.currency ? rate : rateAt(commissionCurrency, date)) : 0;
    return (/^buy$/i.test(record.type) ? -gross : gross) * rate - commission;
  };

  const ibkrPnlHistory = (records, transfers, rateAt) => {
    const accounts = new Map();
    const stock = /^(STK|STOCKS?|ETF)$/i;
    const cash = /^(CASH|FOREX|FX)$/i;
    for (const record of records) {
      if (record.broker !== 'IBKR') continue;
      const key = ledgerAccountKey(record);
      const date = day(record.date);
      const fields = record.fields || {};
      if (!accounts.has(key)) accounts.set(key, {since: date, stockValues: {}, reported: new Map(), stockOnly: true, movements: []});
      const account = accounts.get(key);
      if (date < account.since) account.since = date;
      if (record.type === 'EquitySummaryByReportDateInBase') {
        const rate = rateAt(record.currency, date);
        const value = n(fields.stock) * rate;
        const unrealized = n(fields.changeInUnrealized) * rate;
        if (['options', 'commodities', 'bonds', 'notes'].some(field => Math.abs(n(fields[field])) >= .005)) account.stockOnly = false;
        if (Number.isFinite(value)) account.stockValues[date] = value;
        if (fields.unrealizedFrom && Number.isFinite(unrealized)) account.reported.set(`${fields.unrealizedFrom}/${date}`, unrealized);
      } else if (/^(buy|sell|openposition)$/i.test(record.type) && !fields.emptySnapshot && !cash.test(fields.assetCategory)) {
        if (!stock.test(fields.assetCategory)) account.stockOnly = false;
        else if (/^(buy|sell)$/i.test(record.type)) account.movements.push([date, ibkrStockTradeCash(record, date, rateAt)]);
      } else if (/merger|corporate|spin.?off|tender|liquidat/i.test(record.type)) {
        account.movements.push([date, NaN]);
      }
    }
    for (const leg of transfers) {
      const account = accounts.get(portfolioAccountKey(leg.record.broker, leg.account));
      if (!account) continue;
      const category = leg.record.fields?.assetCategory;
      if (category && !stock.test(category)) account.stockOnly = false;
      account.movements.push([leg.date, (leg.side === 'IN' ? -1 : 1) * leg.value]);
    }
    return accounts;
  };

  const ibkrStockPeriodPnl = (account, from, to) => {
    if (!account?.stockOnly) return NaN;
    const opening = dateAtOrBefore(account.stockValues, from);
    const closing = dateAtOrBefore(account.stockValues, to);
    if (!opening?.startsWith(from.slice(0, 7)) || !closing?.startsWith(to.slice(0, 7)) || closing <= opening) return NaN;
    let pnl = account.stockValues[closing] - account.stockValues[opening];
    for (const [date, amount] of account.movements) {
      if (date > to || date <= opening) continue;
      if (date <= from || date > closing) return NaN;
      pnl += amount;
    }
    return pnl;
  };

  const historicalPositionPnl = (position, date, prices, rateAt) => {
    const month = date.slice(0, 7);
    const positionDate = day(position.date);
    const series = prices[position.priceSeries || holdingSymbol(position)];
    const priceDate = dateAtOrBefore(series, date);
    const reported = position.confirmed && positionDate.startsWith(month);
    const rate = rateAt(position.c, date);
    if (reported && Number.isFinite(position.reportedPnl) &&
        (position.mfPortfolioDetails || !priceDate || priceDate <= positionDate)) return position.reportedPnl * rate;
    const price = priceDate?.startsWith(month) && priceDate >= positionDate ? n(series[priceDate]) : NaN;
    const value = Number.isFinite(price) ? price * position.units * (position.multiplier || 1) : reported ? position.value : NaN;
    const cost = position.broker === 'Revolut' ? position.baseCost : position.cost * rate;
    return value * rate - cost;
  };

  const monthlyTotalPnl = (records, realizedRows, from, to) => {
    if (!(from && to && from <= to)) return [];
    const boundary = new Date(`${from}T00:00:00Z`);
    if (!Number.isFinite(+boundary)) return [];
    const positionRecord = record => /^(buy|sell|openposition)$/i.test(record.type) && !record.fields?.inventoryExcluded;
    const ledger = fullLedger(records);
    const scope = accountScopes.get(records)?.account;
    const positionRecords = ledger.filter(positionRecord);
    const transfers = positionTransfers(ledger);
    const prices = portfolioPrices();
    const rateAt = rateLookup(ledger);
    const ibkr = ibkrPnlHistory(records, transfers, rateAt);
    const firstActivity = new Map();
    for (const record of records) {
      if (!positionRecord(record)) continue;
      const date = day(record.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const key = ledgerAccountKey(record);
      const first = firstActivity.get(key);
      if (!first || date < first.date) firstActivity.set(key, {
        date, opensWithBuy: /^buy$/i.test(record.type) && !(mfCentralOpeningUnits(record) > 0)
      });
    }
    for (const leg of transfers) {
      const key = portfolioAccountKey(leg.record.broker, leg.account);
      if (scope && scope !== key) continue;
      const first = firstActivity.get(key);
      if (!first || leg.date <= first.date) firstActivity.set(key, {date: leg.date, opensWithBuy: false});
    }

    const unrealizedAt = date => {
      const {positions} = reconstructPositions(positionRecords.filter(record => day(record.date) <= date),
        transfers.filter(leg => leg.date <= date), rateAt);
      const values = new Map();
      for (const [account, first] of firstActivity) {
        if (first.date <= date || first.opensWithBuy) values.set(account, 0);
      }
      for (const position of positions) {
        const key = portfolioAccountKey(position.broker, position.account);
        if (!values.has(key)) continue;
        values.set(key, values.get(key) + historicalPositionPnl(position, date, prices, rateAt));
      }
      return values;
    };

    const realized = new Map(realizedRows.map(row => [row.year, row]));
    const dayBefore = date => new Date(+date - 86400000).toISOString().slice(0, 10);
    let openingDate = dayBefore(boundary);
    let periodStart = from;
    let opening = unrealizedAt(openingDate);
    const missingMonths = new Set();
    boundary.setUTCDate(1);
    const rows = monthlyAmounts(recordMonth => {
      while (true) {
        boundary.setUTCMonth(boundary.getUTCMonth() + 1);
        const monthEnd = dayBefore(boundary);
        const closingDate = monthEnd < to ? monthEnd : to;
        const closing = unrealizedAt(closingDate);
        const month = monthEnd.slice(0, 7);
        const monthIndex = Number(monthEnd.slice(5, 7)) - 1;
        const realizedYear = realized.get(monthEnd.slice(0, 4));
        let change = 0;
        for (const account of new Set([...closing.keys(), ...ibkr.keys()])) {
          const history = ibkr.get(account);
          const value = closing.get(account);
          const previous = opening.get(account);
          const reported = history?.reported.get(`${periodStart}/${closingDate}`);
          if (Number.isFinite(reported)) {
            change += reported;
          } else {
            const stockPnl = ibkrStockPeriodPnl(history, openingDate, closingDate);
            // The stock calculation already includes realized PnL, which is added separately below.
            if (Number.isFinite(stockPnl)) change += stockPnl - (realizedYear?.accounts?.[monthIndex]?.get(account) ?? 0);
            else if (Number.isFinite(previous) && Number.isFinite(value)) change += value - previous;
            else if (closingDate >= (firstActivity.get(account)?.date || history?.since)) missingMonths.add(month);
          }
        }
        const realizedPnl = realizedYear?.amounts[monthIndex] ?? 0;
        recordMonth(monthEnd, change + realizedPnl);
        if (monthEnd >= to) break;
        opening = closing;
        openingDate = monthEnd;
        periodStart = boundary.toISOString().slice(0, 10);
      }
    });
    return rows.map(row => ({...row, missingUnrealized: row.amounts.map((_, month) =>
      missingMonths.has(`${row.year}-${String(month + 1).padStart(2, '0')}`))}));
  };

  const positionTransfers = records => reportedTransfers(fullLedger(records)).flatMap(pair => pair.flatMap(leg => {
    if (leg.cash || !leg.inLedger || !(leg.quantity > 0) || !holdingSymbol(leg.record)) return [];
    return [{...leg, quantity: (leg.side === 'OUT' ? -1 : 1) * leg.quantity}];
  }));

  const performanceForNav = (dates, portfolio, analysis) => {
    const flows = analysis.externalFlows
      .concat(analysis.unresolvedDates.map(date => ({date, amount: NaN})))
      .sort((a, b) => a.date.localeCompare(b.date));
    let flowIndex = 0;
    let netFlow = 0;
    const performance = dates.length ? [portfolio[0] >= 0 ? 100 : NaN] : [];
    const segmentStarts = Array(dates.length).fill(false);
    const fundedPeriods = Array(Math.max(0, dates.length - 1)).fill(null);
    const intervalPnl = [];
    while (flowIndex < flows.length && flows[flowIndex].date <= dates[0]) flowIndex++;
    const returns = dates.slice(1).map((date, index) => {
      const previous = portfolio[index];
      const current = portfolio[index + 1];
      let flow = 0;
      let funded = 0;
      let fundedFrom;
      while (flowIndex < flows.length && flows[flowIndex].date <= date) {
        const {amount, date: flowDate} = flows[flowIndex++];
        flow += amount;
        if (amount > 0) {
          funded += amount;
          if (!fundedFrom) fundedFrom = flowDate;
        }
      }
      netFlow += flow;
      const difference = current - previous - flow;
      const profit = Math.abs(difference) < 1e-8 ? 0 : difference;
      intervalPnl.push(profit);
      let result = NaN;
      if (current >= 0) {
        if (previous > 0 && profit >= -previous) result = profit / previous;
        else if (previous === 0 && funded > 0 && profit >= -funded) result = profit / funded;
        else if (previous === 0 && Math.abs(profit) < .005) result = 0;
      }
      if (!Number.isFinite(result)) {
        performance.push(NaN);
        return NaN;
      }
      let lastIndexValue = performance[index];
      if (!Number.isFinite(lastIndexValue) && (previous > 0 || (funded > 0 && result !== 0))) {
        // The first comparable interval after a gap gets a new opening index.
        lastIndexValue = performance[index] = 100;
        segmentStarts[index] = true;
      } else if ((!Number.isFinite(lastIndexValue) || lastIndexValue === 0) && current > 0) {
        performance.push(100);
        segmentStarts[index + 1] = true;
        return NaN;
      }
      performance.push(lastIndexValue * (1 + result));
      // An empty account can keep a flat chart index without contributing
      // zero-return observations. A deposit at the close creates no exposure
      // until the next interval unless this valuation already shows a return.
      const exposedFrom = previous > 0 ? dates[index] : fundedFrom;
      if (exposedFrom && (exposedFrom < date || result !== 0)) {
        fundedPeriods[index] = {result, duration: Math.max(86400000, Date.parse(date) - Date.parse(exposedFrom))};
      }
      return result;
    });
    const difference = portfolio[portfolio.length - 1] - portfolio[0] - netFlow;
    const pnl = Math.abs(difference) < 1e-8 ? 0 : difference;
    return {returns, performance, segmentStarts, fundedPeriods, intervalPnl, netFlow, pnl};
  };

  const returnRiskMetrics = periods => {
    const usable = periods.filter(period => period && period.duration > 0 && Number.isFinite(period.result));
    if (usable.length < 2) return {volatility: NaN, sharpe: NaN, sortino: NaN};
    const mean = values => sum(values) / values.length;
    const returns = usable.map(period => period.result);
    const annualPeriods = Math.min(252, 31557600000 / mean(usable.map(period => period.duration)));
    const root = Math.sqrt(annualPeriods);
    const average = mean(returns);
    const deviation = Math.sqrt(sum(returns.map(value => (value - average) ** 2)) / (returns.length - 1));
    const riskFreePerPeriod = .02 / annualPeriods;
    const excess = average - riskFreePerPeriod;
    const downside = returns.filter(value => value < riskFreePerPeriod).map(value => (value - riskFreePerPeriod) ** 2);
    const volatility = deviation * root;
    // Below half the displayed 0.01% volatility increment, the ratio is
    // dominated by rounding and tiny changes in the denominator.
    const measurableRisk = volatility >= .00005;
    return {volatility, sharpe: measurableRisk ? excess / deviation * root : NaN,
      sortino: measurableRisk && downside.length ? excess / Math.sqrt(mean(downside)) * root : NaN};
  };

  const drawdownSeries = (values, segmentStarts = []) => {
    let peak = 0;
    return values.map((value, index) => {
      if (segmentStarts[index] || !Number.isFinite(value)) peak = 0;
      if (!Number.isFinite(value)) return NaN;
      peak = Math.max(peak, value);
      return peak > 0 ? value / peak - 1 : NaN;
    });
  };

  const moneyWeighted = (startDate, startValue, endDate, endValue, flows) => {
    const unavailable = {cumulative: NaN, annualized: NaN};
    if (!(endDate > startDate) || !(startValue >= 0) || !Number.isFinite(endValue)) return unavailable;
    const periodFlows = flows.filter(flow => flow.date > startDate && flow.date <= endDate);
    if (periodFlows.some(flow => !Number.isFinite(flow.amount))) return unavailable;
    const invested = startValue > 0 || periodFlows.some(flow => flow.amount > 0);
    if (!invested) return unavailable;

    const cash = new Map([[startDate, -startValue], [endDate, endValue]]);
    for (const {date, amount} of periodFlows) cash.set(date, (cash.get(date) || 0) - amount);
    const entries = [...cash].filter(([, amount]) => Math.abs(amount) >= .005).sort(([a], [b]) => a.localeCompare(b));
    if (!entries.length) return {cumulative: 0, annualized: NaN};
    // A zero NAV after a full withdrawal adds no capital event to the IRR period.
    const first = Date.parse(entries[0][0]);
    const last = Date.parse(entries[entries.length - 1][0]);
    const year = 31557600000;
    const duration = last - first;

    if (!entries.some(([, amount]) => amount < 0)) {
      if (startValue === 0 && periodFlows.every(flow => flow.date === endDate && flow.amount > 0)) {
        return {cumulative: endValue / sum(periodFlows.map(flow => flow.amount)) - 1, annualized: NaN};
      }
      return unavailable;
    }
    if (!entries.some(([, amount]) => amount > 0) && endValue === 0 && entries[0][0] < endDate) {
      return {cumulative: -1, annualized: -1};
    }
    if (entries.length === 2 && entries[0][1] < 0 && entries[1][1] > 0 && duration > 0) {
      const logReturn = Math.log(entries[1][1] / -entries[0][1]);
      return {cumulative: Math.expm1(logReturn), annualized: Math.expm1(logReturn * year / duration)};
    }
    if (duration > 0) {
      const dated = entries.map(([date, amount]) => [(Date.parse(date) - first) / duration, amount]);
      const valueAt = logReturn => sum(dated.map(([elapsed, amount]) => amount * Math.exp(-logReturn * elapsed)));
      const atZero = valueAt(0);
      if (Math.abs(atZero) < 1e-8) return {cumulative: 0, annualized: 0};
      let outside = Math.sign(atZero) / 64;
      while (Math.abs(outside) < 64 && Math.sign(valueAt(outside)) === Math.sign(atZero)) outside *= 2;
      if (Math.sign(valueAt(outside)) !== Math.sign(atZero)) {
        let inside = 0;
        for (let i = 0; i < 55; i++) {
          const middle = (inside + outside) / 2;
          if (Math.sign(valueAt(middle)) === Math.sign(atZero)) inside = middle;
          else outside = middle;
        }
        const logReturn = (inside + outside) / 2;
        return {cumulative: Math.expm1(logReturn), annualized: Math.expm1(logReturn * year / duration)};
      }
    }
    // A cash-flow sequence can have no useful IRR root. Use a period estimate
    // for cumulative MWR and leave the XIRR field unavailable.
    const end = Date.parse(endDate);
    const from = startValue > 0 ? Date.parse(startDate) : first;
    const elapsed = end - from;
    const capital = startValue + sum(periodFlows.map(flow => flow.amount * (end - Date.parse(flow.date)) / elapsed));
    const cumulative = elapsed > 0 && capital > 0 ? (endValue - startValue - sum(periodFlows.map(flow => flow.amount))) / capital : NaN;
    return {cumulative, annualized: NaN};
  };

  const monthlyReturnRows = ({dates, portfolio, pr, fundedPeriods, segmentStarts}, flows, method) => {
    const months = new Map();
    const years = new Map();
    const calendarMonth = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
    const addObservation = (periods, key, index, earliestOpeningMonth) => {
      const span = periods.get(key);
      if (span) {
        span.end = index;
      } else {
        // After a gap, use the first available value within the period as its opening.
        const start = calendarMonth(dates[index - 1]) >= earliestOpeningMonth ? index - 1 : index;
        periods.set(key, {start, end: index});
      }
    };
    for (let index = 1; index < dates.length; index++) {
      const date = dates[index];
      const year = date.slice(0, 4);
      addObservation(months, date.slice(0, 7), index, calendarMonth(date) - 1);
      addObservation(years, year, index, Number(year) * 12 - 1);
    }
    const periodReturn = span => {
      if (!span) return NaN;
      const {start, end} = span;
      if (!fundedPeriods.slice(start, end).some(Boolean) || segmentStarts.slice(start + 1, end + 1).some(Boolean)) return NaN;
      return method === 'mwr' ? moneyWeighted(dates[start], portfolio[start], dates[end], portfolio[end], flows).cumulative
        : compound(pr.slice(start, end));
    };
    return [...years.keys()].reverse().map(year => ({
      year,
      rates: Array.from({length: 12}, (_, month) => periodReturn(months.get(`${year}-${String(month + 1).padStart(2, '0')}`))),
      yearRate: periodReturn(years.get(year))
    }));
  };

  const benchmarkWithFlows = (startDate, startValue, endDate, flows, closes) => {
    if (!(startValue >= 0) || !(endDate > startDate) || !closes) return NaN;
    const openingPrice = valueAtOrBefore(closes, startDate);
    if (startValue > 0 && !(openingPrice > 0)) return NaN;
    let units = startValue > 0 ? startValue / openingPrice : 0;
    let cash = 0;
    const daily = new Map();
    for (const flow of flows) {
      if (flow.date <= startDate || flow.date > endDate) continue;
      if (!Number.isFinite(flow.amount)) return NaN;
      daily.set(flow.date, (daily.get(flow.date) || 0) + flow.amount);
    }
    for (const [date, amount] of [...daily].sort(([a], [b]) => a.localeCompare(b))) {
      if (!amount) continue;
      const price = valueAtOrBefore(closes, date);
      if (!(price > 0)) return NaN;
      const balance = units * price + cash + amount;
      // An excess withdrawal leaves a cash deficit that the next deposit repays.
      units = Math.max(0, balance) / price;
      cash = Math.min(0, balance);
    }
    const closingPrice = valueAtOrBefore(closes, endDate);
    return closingPrice > 0 ? units * closingPrice + cash : NaN;
  };

  const lastMeasuredSpan = (values, segmentStarts, fundedPeriods, through = values.length - 1) => {
    for (let end = through; end > 0;) {
      if (!Number.isFinite(values[end])) { end--; continue; }
      let start = end;
      while (start > 0 && !segmentStarts[start] && Number.isFinite(values[start - 1])) start--;
      if (values[start] > 0 && fundedPeriods.slice(start, end).some(Boolean)) {
        return {start, end, cumulative: values[end] / values[start] - 1};
      }
      end = start - 1;
    }
    return null;
  };

  window.portfolioFlowTools = {analyze, positionTransfers, performanceForNav, rateLookup, drawdownSeries,
    returnRiskMetrics, moneyWeighted, benchmarkWithFlows, lastMeasuredSpan, monthlyNetCashFlows, monthlyRealizedPnl, monthlyTotalPnl,
    monthlyReturnRows};

  const previousModel = analyticsModel;
  analyticsModel = range => {
    const model = previousModel(range);
    const estimatedNav = estimatedRevolutNav.has(model.nav);
    const dates = model.dates || [];
    const portfolio = model.portfolio || [];
    const flowAnalysis = analyze(portfolioLedger(), {account: model.accountScope});
    const {returns: pr, performance, segmentStarts, fundedPeriods, intervalPnl, netFlow, pnl} = performanceForNav(dates, portfolio, flowAnalysis);
    const byDate = new Map(dates.map((date, index) => [date, performance[index]]));
    let segment = 0;
    const segments = new Map(dates.map((date, index) => [date, segment += Number(segmentStarts[index])]));
    const common = model.common || [];
    const pv = common.map(date => byDate.get(date));
    const commonSegmentStarts = common.map((date, index) => index > 0 && segments.get(date) !== segments.get(common[index - 1]));
    const ddSeries = values => drawdownSeries(values, values === performance ? segmentStarts : values === pv ? commonSegmentStarts : []);
    const metric = values => {
      const start = values === portfolio ? Math.max(0, segmentStarts.lastIndexOf(true)) : 0;
      const adjusted = values === portfolio ? performance.slice(start) : values;
      const isPortfolio = values === portfolio;
      const observationDates = isPortfolio ? dates.slice(start) : common;
      const periods = isPortfolio ? fundedPeriods.slice(start) : adjusted.slice(1).map((value, index) => ({
        result: value / adjusted[index] - 1,
        duration: Date.parse(observationDates[index + 1]) - Date.parse(observationDates[index])
      }));
      const {volatility, sharpe} = returnRiskMetrics(periods);
      const drawdowns = ddSeries(values === portfolio ? performance : adjusted).filter(Number.isFinite);
      const years = (Date.parse(observationDates[observationDates.length - 1]) - Date.parse(observationDates[0])) / 31557600000;
      const first = adjusted[0];
      const last = adjusted.at(-1);
      const total = periods.some(Boolean) && first > 0 && last >= 0 ? last / first - 1 : NaN;
      const cagr = years > 0 ? (1 + total) ** (1 / years) - 1 : NaN;
      return [pct(cagr), pct(volatility), num(sharpe), pct(drawdowns.length ? Math.min(...drawdowns) : NaN), pct(total)];
    };
    const growth = values => values === pv ? pv : model.growth(values);
    return {...model, pr, rd: dates.slice(1), performance, segmentStarts, commonSegmentStarts, fundedPeriods, intervalPnl,
      pv, growth, ddSeries, metric, flowAdjusted: true, flowAnalysis, netFlow, pnl, estimatedNav};
  };
})();
