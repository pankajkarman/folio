(() => {
  const seriesDates = new WeakMap();
  const valueAtOrBefore = (series, date) => {
    if (!series || typeof series !== 'object') return NaN;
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
    return match >= 0 ? n(series[dates[match]]) : NaN;
  };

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
      return historyValueAt(history.get(currency) || [], date);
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
      const price = transferPrice > 0 ? transferPrice : valueAtOrBefore(prices[holdingSymbol(record)], date);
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
    const external = [];
    const unresolved = [];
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
        if (scope ? !sameAccount(leg.record.broker + '|' + leg.account, scope) : !leg.inLedger) continue;
        const value = transitValue ?? leg.value;
        if (Number.isFinite(value)) external.push({date: leg.date, amount: leg.side === 'OUT' ? -value : value});
        else unresolved.push(leg.date);
      }
    }
    return {twrFlows: external, externalFlows: external, internalTransferLegs, unresolvedTransfers: unresolved.length, unresolvedDates: unresolved};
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
    const performance = dates.length ? [100] : [];
    while (flowIndex < flows.length && flows[flowIndex].date <= dates[0]) flowIndex++;
    const returns = dates.slice(1).map((date, index) => {
      const previous = portfolio[index];
      const current = portfolio[index + 1];
      let flow = 0;
      let funded = 0;
      while (flowIndex < flows.length && flows[flowIndex].date <= date) {
        const amount = flows[flowIndex++].amount;
        flow += amount;
        if (amount > 0) funded += amount;
      }
      netFlow += flow;
      const difference = current - previous - flow;
      const profit = Math.abs(difference) < 1e-8 ? 0 : difference;
      let result = NaN;
      if (previous > 0 && profit >= -previous) result = profit / previous;
      else if (previous === 0 && funded > 0 && profit >= -funded) result = profit / funded;
      else if (previous === 0 && Math.abs(profit) < .005) result = 0;
      performance.push(performance[performance.length - 1] * (1 + result));
      return result;
    });
    const difference = portfolio[portfolio.length - 1] - portfolio[0] - netFlow;
    const pnl = Math.abs(difference) < 1e-8 ? 0 : difference;
    return {returns, performance, netFlow, pnl};
  };

  window.portfolioFlowTools = {analyze, positionTransfers, performanceForNav, rateLookup};

  const previousModel = analyticsModel;
  analyticsModel = range => {
    const model = previousModel(range);
    const dates = model.dates || [];
    const portfolio = model.portfolio || [];
    if (dates.length < 2) return model;

    const flowAnalysis = analyze(imported, {account: model.accountScope});
    const {returns: pr, performance, netFlow, pnl} = performanceForNav(dates, portfolio, flowAnalysis);
    const byDate = new Map(dates.map((date, index) => [date, performance[index]]));
    const common = model.common || [];
    const pv = common.map(date => byDate.get(date));
    const ddSeries = values => {
      let high = -Infinity;
      return values.map(value => {
        if (!Number.isFinite(value)) return NaN;
        high = Math.max(high, value);
        return value / high - 1;
      });
    };
    const metric = values => {
      const adjusted = values === portfolio ? performance : values;
      const returns = values === portfolio ? pr : adjusted.slice(1).map((value, index) => value / adjusted[index] - 1);
      const finite = returns.filter(Number.isFinite);
      const drawdowns = ddSeries(adjusted).filter(Number.isFinite);
      const years = adjusted.length > 1 ? (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / 31557600000 : 0;
      const first = adjusted[0];
      const last = adjusted.at(-1);
      const cagr = years > 0 && first > 0 && last > 0 ? (last / first) ** (1 / years) - 1 : NaN;
      const total = first > 0 && last > 0 ? last / first - 1 : NaN;
      return [pct(cagr), pct(finite.length > 1 ? sd(finite) * Math.sqrt(252) : NaN), num(finite.length > 1 ? (avg(finite) - rf) / sd(finite) * Math.sqrt(252) : NaN), pct(drawdowns.length ? Math.min(...drawdowns) : NaN), pct(total)];
    };
    return {...model, pr, rd: dates.slice(1), performance, pv, ddSeries, metric, flowAdjusted: true, flowAnalysis, netFlow, pnl};
  };
})();
