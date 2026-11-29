// Views can select records for display while inventory and transfers still use the full ledger.
const accountScopes = new WeakMap();
const ledgerAccount = record => {
  const fields = record.fields;
  // Older Flex imports saved the contra account as this row's label.
  const owner = ['Transfer', 'TradeTransfer'].includes(record.type) && fields?.accountId;
  return String((owner !== '-' && owner) || fields?.accountLabel || fields?.statementSlot || 'Default');
};
const portfolioAccountKey = (broker, account) => {
  if (broker === 'MFCentral') return 'MFCentral|MF';
  if (broker === 'eToro' && account === 'Default') return 'eToro|EToro';
  return `${broker}|${account}`;
};
const ledgerAccountKey = record => portfolioAccountKey(record.broker, ledgerAccount(record));
const holdingSymbol = record => String(record.symbol || '').trim().toUpperCase();
const fullLedger = records => accountScopes.get(records)?.ledger || records;
function recordsForAccount(records, account) {
  const ledger = fullLedger(records);
  if (account === 'all') return ledger;
  const scoped = ledger.filter(record => ledgerAccountKey(record) === account);
  accountScopes.set(scoped, {account, ledger});
  return scoped;
}

function reportedNavSeries(rows, rateAt = currency => currency === 'EUR' ? 1 : NaN) {
  const accounts = new Set();
  const daily = new Map();
  for (const row of rows) {
    const account = row.broker + '|' + ledgerAccount(row);
    const date = day(row.date);
    const value = n(row.fields?.total) * rateAt(row.currency, date);
    if (!Number.isFinite(value)) continue;
    accounts.add(account);
    if (!daily.has(date)) daily.set(date, new Map());
    daily.get(date).set(account, value);
  }
  // A partial account total can look like a withdrawal on one day and a deposit the next.
  return Object.fromEntries([...daily].filter(([, values]) => values.size === accounts.size)
    .map(([date, values]) => [date, sum([...values.values()])]));
}

function reconstructPositions(records, transferLegs, rateAt = () => NaN) {
  const epsilon = 1e-8;
  const inventory = new Map();
  const snapshots = new Map();
  const events = [];
  const warnings = [];
  const transferred = new Map();
  const saleBasis = new Map();
  const saleBasisInBase = new Map();
  const mfPositions = mfCentralPositionIdentities(records);
  const mfPortfolioCutoffs = new Map();
  const mfBalanceGaps = new Set();
  const timestamp = record => String(record.date).replace(/\D/g, '').padEnd(14, '0');
  const contractIds = new Map();
  const symbolKey = record => JSON.stringify([record.broker, holdingSymbol(record), record.currency]);
  for (const record of records) {
    const id = record.fields?.conid;
    if (!id || id === '0') continue;
    const key = symbolKey(record);
    if (!contractIds.has(key)) contractIds.set(key, id);
    else if (contractIds.get(key) !== id) contractIds.set(key, null);
  }
  const keyFor = (record, account) => JSON.stringify([record.broker, account, record.currency,
    mfPositions.get(record)?.scheme || (record.broker === 'eToro' && record.fields?.positionId) ||
      (record.fields?.conid !== '0' && record.fields?.conid) || contractIds.get(symbolKey(record)) || holdingSymbol(record)]);
  function position(record, account) {
    const key = keyFor(record, account);
    const priceSeries = mfPositions.get(record)?.id || record.fields?.priceSeries;
    if (!inventory.has(key)) inventory.set(key, {broker: record.broker, account, symbol: record.symbol,
      c: record.currency, units: 0, lots: [], last: NaN, date: '', value: NaN, confirmed: false,
      ...(priceSeries ? {priceSeries} : {})});
    return inventory.get(key);
  }
  for (const record of orderMfCentralTrades(records, mfPositions)) {
    if (record.fields?.inventoryExcluded) continue;
    const type = record.type.toLowerCase();
    const time = timestamp(record);
    const account = mfPositions.get(record)?.account || ledgerAccount(record);
    if (type === 'openposition' && (record.symbol || record.fields?.emptySnapshot)) {
      const date = time.slice(0, 8);
      const key = JSON.stringify([record.broker, account, date]);
      if (!snapshots.has(key)) snapshots.set(key, {broker: record.broker, account, date, groups: new Map(), complete: false});
      if (!record.fields?.partialSnapshot) {
        snapshots.get(key).complete = true;
        if (record.fields?.mfPortfolioDetails) snapshots.get(key).portfolioDetails = true;
      }
      if (record.fields?.emptySnapshot) continue;
      const groups = snapshots.get(key).groups;
      const asset = keyFor(record, account);
      if (!groups.has(asset)) groups.set(asset, []);
      groups.get(asset).push(record);
      if (record.fields?.mfPortfolioCutoff) {
        const source = record.sourceFile || '';
        if (!mfPortfolioCutoffs.has(date)) mfPortfolioCutoffs.set(date, new Map());
        const holdings = mfPortfolioCutoffs.get(date);
        if (!holdings.has(source)) holdings.set(source, new Set());
        holdings.get(source).add(asset);
      }
    } else if (record.symbol && (type === 'buy' || type === 'sell')) {
      const quantity = Math.abs(n(record.quantity)) * (type === 'buy' ? 1 : -1);
      events.push({time, record, account, quantity});
    }
  }
  for (const snapshot of snapshots.values()) events.push({time: snapshot.date + '999999', snapshot});
  for (const [date, portfolioCutoff] of mfPortfolioCutoffs) events.push({time: date + '999999', portfolioCutoff});
  for (const leg of transferLegs) {
    const date = leg.date.replace(/-/g, '');
    const recorded = timestamp(leg.record);
    events.push({...leg, time: recorded.startsWith(date) ? recorded : date + '000000', transfer: true});
  }
  // At the same instant, the outgoing transfer provides lots for the incoming leg.
  const order = event => event.transfer ? (event.quantity < 0 ? 1 : 2) : 0;
  events.sort((a, b) => a.time.localeCompare(b.time) || order(a) - order(b));
  const basis = lots => lots.reduce((total, lot) => total + lot.units * lot.price, 0);
  const baseBasis = lots => lots.reduce((total, lot) => total + lot.units * lot.basePrice, 0);
  const mfSnapshotRank = ({fields}) => (fields.mfPortfolioDetails ? 8 : 0) + (Number.isFinite(n(fields.positionValue)) ? 4 : 0) +
    (Number.isFinite(n(fields.costBasisMoney)) ? 2 : 0) + (fields.mfAggregateSnapshot ? 0 : 1);
  const bestMfSnapshot = rows => rows.reduce((current, row) => mfSnapshotRank(row) >= mfSnapshotRank(current) ? row : current);
  const mfSnapshotForFolio = (rows, ident, date) => {
    if (rows.length < 2 || !ident.folio || !(ident.folios?.size > 1)) return bestMfSnapshot(rows);
    const otherFolios = [...ident.folios].filter(folio => folio !== ident.folio).flatMap(folio => {
      const account = `Folio ${folio}`;
      const group = snapshots.get(JSON.stringify([mfCentralBroker, account, date]))?.groups.get(keyFor(rows[0], account));
      return group ? [bestMfSnapshot(group)] : [];
    });
    const otherUnits = sum(otherFolios.map(row => n(row.quantity)));
    if (!(otherUnits > 0)) return bestMfSnapshot(rows);

    // Earlier imports could attach a blank-folio total to the preceding folio.
    const totals = row => rows.some(detail => detail !== row && n(detail.quantity) > 0 &&
      Math.abs(n(row.quantity) - n(detail.quantity) - otherUnits) < .001 &&
      ['positionValue', 'costBasisMoney'].some(field =>
        Math.abs(n(row.fields[field]) - n(detail.fields[field]) - sum(otherFolios.map(peer => n(peer.fields[field])))) < .05));
    const individual = rows.filter(row => !totals(row));
    return bestMfSnapshot(individual.length ? individual : rows);
  };
  for (const event of events) {
    if (event.portfolioCutoff) {
      // The complete report replaces positions reconstructed from its workbook up to this date.
      for (const [key, item] of inventory) {
        const reported = event.portfolioCutoff.get(item.sourceFile || '');
        if (item.broker === mfCentralBroker && reported && !reported.has(key)) inventory.delete(key);
      }
      continue;
    }
    if (event.snapshot) {
      const {broker, account, date, complete, portfolioDetails} = event.snapshot;
      const groups = portfolioDetails ? new Map([...event.snapshot.groups].filter(([, rows]) =>
        rows.some(row => row.fields?.mfPortfolioDetails))) : event.snapshot.groups;
      if (complete) for (const [key, item] of inventory) {
        if (item.broker === broker && item.account === account && !groups.has(key)) inventory.delete(key);
      }
      for (let rows of groups.values()) {
        const ident = mfPositions.get(rows[0]);
        if (ident) {
          // CAS rows state the entire balance for a folio and scheme on this date.
          const latest = mfSnapshotForFolio(rows, ident, date);
          rows = [latest];
          if (!latest.fields.mfPortfolioCutoff && !ident.folio && ident.folios?.size > 1) {
            const matching = [...ident.folios].map(folio => inventory.get(keyFor(latest, `Folio ${folio}`)))
              .filter(item => item?.units > 0);
            if (matching.length) {
              inventory.delete(keyFor(latest, account));
              const units = sum(matching.map(item => item.units));
              const value = n(latest.fields.positionValue);
              const quantityMatches = Math.abs(units - n(latest.quantity)) < .001;
              if (quantityMatches && Number.isFinite(value)) {
                for (const item of matching) {
                  if (item.date === date && Number.isFinite(item.value) && item.confirmed) continue;
                  item.last = value / units;
                  item.value = item.last * item.units;
                  item.date = date;
                }
              } else if (!quantityMatches) {
                warnings.push(latest.symbol + ': consolidated CAS balance does not match the individual folios.');
              }
              continue;
            }
          }
        }
        const item = position(rows[0], account);
        const units = sum(rows.map(row => n(row.quantity)));
        const totals = rows.map(row => {
          const fields = row.fields;
          const multiplier = n(fields.multiplier) > 0 ? n(fields.multiplier) : 1;
          const size = n(row.quantity) * multiplier;
          const pnl = n(fields.fifoPnlUnrealized);
          let cost = n(fields.costBasisMoney);
          let value = n(fields.positionValue);
          if (!Number.isFinite(cost)) cost = n(fields.costBasisPrice) * size;
          if (!Number.isFinite(value)) value = n(fields.markPrice) * size;
          if (!Number.isFinite(cost)) cost = value - pnl;
          if (!Number.isFinite(value)) value = cost + pnl;
          return {cost, value, pnl};
        });
        const cost = sum(totals.map(row => row.cost));
        const value = sum(totals.map(row => row.value));
        const sameUnits = Math.abs(item.units - units) < epsilon;
        if (!sameUnits || (Number.isFinite(cost) && !(Math.abs(basis(item.lots) - cost) < .005))) {
          item.lots = units ? [{units, price: cost / units, summary: true}] : [];
        }
        const multiplier = n(rows[0].fields.multiplier) > 0 ? n(rows[0].fields.multiplier) : item.multiplier || 1;
        Object.assign(item, {units, value, last: !complete && !Number.isFinite(value) ? item.last : value / units / multiplier, multiplier,
          reportedPnl: sum(totals.map(row => row.pnl)), date, confirmed: true, shortReported: units < 0});
        if (broker === mfCentralBroker) {
          item.sourceFile = rows[0].sourceFile;
          item.mfPortfolioDetails = !!rows[0].fields.mfPortfolioDetails;
          if (item.mfPortfolioDetails) item.symbol = rows[0].symbol;
        }
        if (ident?.folio && ident.folios?.size > 1) {
          const aggregateKey = keyFor(rows[0], 'MFCentral');
          const aggregate = inventory.get(aggregateKey);
          if (!aggregate) continue;
          const reported = [...ident.folios].map(folio => inventory.get(keyFor(rows[0], `Folio ${folio}`)))
            .filter(holding => holding?.confirmed && holding.date === date && holding.units > 0);
          // A later folio breakdown can replace a balance previously reported only at scheme level.
          if (reported.length > 1 && Math.abs(sum(reported.map(holding => holding.units)) - aggregate.units) < .001) {
            inventory.delete(aggregateKey);
          }
        }
      }
      continue;
    }
    const {record, account, quantity, pairId, transfer} = event;
    if (!Number.isFinite(quantity) || !quantity) continue;
    const item = position(record, account);
    const fields = record.fields || {};
    if (item.broker === mfCentralBroker) item.sourceFile = record.sourceFile;
    const reportedOpening = !transfer && item.broker === mfCentralBroker ? mfCentralOpeningUnits(record) : NaN;
    if (Number.isFinite(reportedOpening) && Math.abs(item.units - reportedOpening) > mfCentralUnitTolerance) {
      // A reported count corrects missing or duplicated units. Their original cost is unavailable.
      item.units = reportedOpening;
      item.lots = reportedOpening > epsilon ? [{units: reportedOpening, price: NaN, summary: true}] : [];
      if (reportedOpening > epsilon) mfBalanceGaps.add(item.symbol);
    }
    const multiplier = n(fields.multiplier) > 0 ? n(fields.multiplier) : item.multiplier || 1;
    item.multiplier = multiplier;
    let price = n(fields.tradePrice);
    const size = Math.abs(quantity);
    if (!transfer && !Number.isFinite(price)) price = Math.abs(n(record.amount)) / size / multiplier;
    if (transfer) {
      const marketValue = n(fields.positionAmount);
      const baseValue = n(fields.positionAmountInBase);
      const rate = record.currency === (fields.baseCurrency || 'EUR') ? 1 : n(fields.fxRateToBase);
      price = Number.isFinite(marketValue) ? Math.abs(marketValue / size / multiplier)
        : Number.isFinite(baseValue) && rate > 0 ? Math.abs(baseValue / rate / size / multiplier) : n(fields.transferPrice || fields.closePrice || fields.tradePrice);
    }
    if (Number.isFinite(price)) {
      item.last = price;
      item.date = event.time.slice(0, 8);
    }
    item.value = NaN;
    item.reportedPnl = NaN;
    item.confirmed = false;
    let remaining = size;
    const consumed = [];
    const openingLot = item.lots[0];
    const soldBasis = n(fields.costBasis);
    // A summary snapshot can cover several unknown tax lots. Prefer the
    // broker's disposal basis to a proportional estimate when it is supplied.
    if (!transfer && quantity < 0 && openingLot?.summary && openingLot.units > size && Number.isFinite(soldBasis)) {
      openingLot.price = (openingLot.units * openingLot.price - Math.abs(soldBasis)) / (openingLot.units - size);
    }
    while (remaining > epsilon && item.lots.length && Math.sign(item.lots[0].units) !== Math.sign(quantity)) {
      const lot = item.lots[0];
      const used = Math.min(remaining, Math.abs(lot.units));
      consumed.push({...lot, units: used});
      lot.units += Math.sign(quantity) * used;
      remaining -= used;
      if (Math.abs(lot.units) < epsilon) item.lots.shift();
    }
    if (transfer && pairId && quantity < 0) transferred.set(pairId, consumed);
    if (!transfer && quantity < 0 && remaining <= epsilon) {
      saleBasis.set(record, Number.isFinite(soldBasis) ? Math.abs(soldBasis) : basis(consumed));
      if (record.broker === 'Revolut') saleBasisInBase.set(record, baseBasis(consumed));
    }
    if (remaining > epsilon) {
      const carried = transfer && quantity > 0 && transferred.get(pairId);
      const reported = n(fields.costBasisMoney || fields.costBasis || fields.cost);
      const transferCost = Number.isFinite(reported) ? Math.abs(reported / size) : n(fields.costBasisPrice);
      if (carried && remaining === size) {
        for (const lot of carried) {
          const units = Math.min(remaining, lot.units);
          item.lots.push({units, price: Number.isFinite(lot.price) ? lot.price : transferCost});
          remaining -= units;
        }
      }
      const fee = Number.isFinite(n(record.fee)) && (!fields.ibCommissionCurrency || fields.ibCommissionCurrency === item.c)
        ? Math.abs(n(record.fee)) : 0;
      const unitCost = transfer ? transferCost : price * multiplier + (Number.isFinite(n(fields.tradePrice)) ? Math.sign(quantity) * fee / size : 0);
      const lot = {units: Math.sign(quantity) * remaining, price: unitCost};
      if (!transfer && (record.broker === 'Revolut' || record.broker === 'MFCentral') && Number.isFinite(n(fields.netCash))) {
        // Total Amount has the executed cash value. The displayed share price can be rounded.
        lot.price = Math.abs(n(fields.netCash)) / size;
      }
      if (!transfer && record.broker === 'Revolut' && Number.isFinite(n(fields.netCash))) {
        const direct = n(fields.fxRateToBase);
        const baseRate = fields.baseCurrency === 'EUR' ? 1 : rateAt(fields.baseCurrency, day(record.date));
        const rate = record.currency === 'EUR' ? 1
          : direct > 0 && baseRate > 0 ? direct * baseRate : rateAt(record.currency, day(record.date));
        lot.basePrice = lot.price * rate;
      }
      if (remaining > epsilon) item.lots.push(lot);
    }
    item.units = Number.isFinite(reportedOpening) ? n(fields.mfBalanceUnits) : item.units + quantity;
    if (Math.abs(item.units) < epsilon) inventory.delete(keyFor(record, account));
  }
  const positions = [];
  for (const item of inventory.values()) {
    if (!Number.isFinite(item.units) || Math.abs(item.units) < epsilon) continue;
    if (item.units < 0 && !item.confirmed && !item.shortReported) {
      warnings.push(item.symbol + ': unmatched sales; opening position missing.');
      continue;
    }
    const {lots, ...holding} = item;
    positions.push({...holding, cost: basis(lots), ...(item.broker === 'Revolut' ? {baseCost: baseBasis(lots)} : {})});
  }
  if (positions.some(item => !item.confirmed)) warnings.push('Positions after trades or transfers use available cost lots and the latest available mark.');
  for (const symbol of mfBalanceGaps) warnings.push(`${symbol}: CAS unit balances reconcile the quantity. Cost basis is unavailable for unmatched units.`);
  if (records.some(record => record.fields?.inventoryExcluded)) warnings.push('eToro derivative and short trades are recorded as activity. Open valuation needs broker-reported equity.');
  if (records.some(record => /split|merger|corporate/i.test(record.type))) warnings.push('Corporate actions require reconciliation; trade-only quantities may be incomplete.');
  return {positions, saleBasis, saleBasisInBase, warnings};
}
