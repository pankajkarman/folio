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

  const accountKey = record => {
    const account = record.fields?.accountLabel || record.fields?.statementSlot;
    return account ? `${record.broker || 'Unknown'}|${account}` : '';
  };

  const rateLookup = records => {
    const history = new Map();
    records.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(record => {
      const currency = String(record.currency || record.fields?.fromCurrency || '').toUpperCase();
      let rate = n(record.fields?.fxRateToBase);
      if (record.type === 'ConversionRate' && record.fields?.toCurrency === 'EUR') rate = n(record.fields?.rate);
      if (!currency || !(rate > 0)) return;
      if (!history.has(currency)) history.set(currency, []);
      history.get(currency).push([day(record.date), rate]);
    });
    return (currency, date) => {
      currency = String(currency || '').toUpperCase();
      if (currency === 'EUR') return 1;
      const uploadedRate = valueAtOrBefore(prices[`FX:${currency}`], date);
      if (uploadedRate > 0) return uploadedRate;
      return historyValueAt(history.get(currency) || [], date);
    };
  };

  const priceAt = (symbol, date) => {
    return valueAtOrBefore(prices[String(symbol || '').toUpperCase()], date);
  };

  const flowCandidates = records => {
    const rateAt = rateLookup(records);
    return records.flatMap(record => {
      const type = String(record.type || '');
      const text = `${type} ${record.symbol || ''} ${record.fields?.description || ''}`.toLowerCase();
      const deposit = /deposit|incoming|transfer in|received|journal in/.test(text);
      const withdrawal = /withdraw|outgoing|transfer out|delivered|journal out/.test(text);
      const transfer = /transfer|journal|position move|delivery/.test(text);
      if (!deposit && !withdrawal && !transfer) return [];

      const date = day(record.date);
      const currency = String(record.currency || '').toUpperCase();
      const rate = rateAt(currency, date);
      if (!(rate > 0)) return [];

      const quantity = n(record.quantity || record.fields?.quantity || record.fields?.position);
      let amount = n(record.amount || record.fields?.proceeds || record.fields?.positionValue);
      if (!Number.isFinite(amount) || amount === 0) {
        const price = priceAt(record.symbol, date);
        if (Number.isFinite(quantity) && price > 0) amount = Math.abs(quantity * price);
      }
      if (!Number.isFinite(amount) || amount === 0) return [];

      if (deposit && !withdrawal) amount = Math.abs(amount);
      else if (withdrawal && !deposit) amount = -Math.abs(amount);
      else if (transfer && Number.isFinite(quantity) && quantity !== 0) amount = Math.sign(quantity) * Math.abs(amount);

      return [{
        date,
        amount: amount * rate,
        nativeAmount: amount,
        currency,
        account: accountKey(record),
        transfer,
        text
      }];
    });
  };

  const pairInternalTransfers = candidates => {
    const paired = new Set();
    const ordered = candidates.map((flow, index) => ({...flow, index})).sort((a, b) => a.date.localeCompare(b.date));
    ordered.forEach((flow, position) => {
      if (paired.has(flow.index)) return;
      let match;
      for (let index = position + 1; index < ordered.length; index += 1) {
        const other = ordered[index];
        const days = (Date.parse(other.date) - Date.parse(flow.date)) / 86400000;
        if (days > 5) break;
        if (paired.has(other.index) || Math.sign(flow.amount) === Math.sign(other.amount)) continue;
        const tolerance = Math.max(1, Math.abs(flow.amount) * .01);
        const sameValue = Math.abs(Math.abs(flow.amount) - Math.abs(other.amount)) <= tolerance;
        const differentKnownAccounts = flow.account && other.account && flow.account !== other.account;
        if (sameValue && flow.currency === other.currency && (differentKnownAccounts || (flow.transfer && other.transfer))) {
          match = other;
          break;
        }
      }
      if (match) {
        paired.add(flow.index);
        paired.add(match.index);
      }
    });
    return paired;
  };

  const analyze = records => {
    const candidates = flowCandidates(records);
    const internal = pairInternalTransfers(candidates);
    const clean = flow => ({date: flow.date, amount: flow.amount});
    return {
      twrFlows: candidates.map(clean),
      externalFlows: candidates.filter((_, index) => !internal.has(index)).map(clean),
      internalTransferLegs: internal.size,
      unresolvedTransfers: records.filter(record => /transfer|journal|position move|delivery/i.test(String(record.type || ''))).length - candidates.filter(flow => flow.transfer).length
    };
  };

  const positionTransfers = records => {
    const legs = records.flatMap((record, index) => {
      const type = String(record.type || '');
      const text = `${type} ${record.fields?.description || ''}`.toLowerCase();
      if (!/transfer|journal|position move|delivery/.test(text) || !record.symbol) return [];
      let quantity = n(record.quantity || record.fields?.quantity || record.fields?.position);
      if (!Number.isFinite(quantity) || quantity === 0) return [];
      if (/out|deliver|withdraw|journal out/.test(text)) quantity = -Math.abs(quantity);
      else if (/\bin\b|receive|deposit|journal in/.test(text)) quantity = Math.abs(quantity);
      return [{
        index,
        record,
        broker: String(record.broker || 'Unknown'),
        account: record.fields?.statementSlot || record.fields?.accountLabel || 'Default',
        symbol: String(record.symbol),
        currency: String(record.currency || ''),
        date: day(record.date),
        quantity
      }];
    });

    const paired = new Set();
    let pairNumber = 0;
    legs.forEach((leg, index) => {
      if (paired.has(leg.index)) return;
      const match = legs.slice(index + 1).find(other => {
        if (paired.has(other.index) || Math.sign(leg.quantity) === Math.sign(other.quantity)) return false;
        const days = Math.abs(Date.parse(leg.date) - Date.parse(other.date)) / 86400000;
        const tolerance = Math.max(1e-8, Math.abs(leg.quantity) * 1e-6);
        return leg.symbol === other.symbol && leg.currency === other.currency && (leg.broker !== other.broker || leg.account !== other.account) && days <= 5 && Math.abs(Math.abs(leg.quantity) - Math.abs(other.quantity)) <= tolerance;
      });
      if (!match) return;
      const pairId = `transfer-${++pairNumber}`;
      leg.pairId = pairId;
      match.pairId = pairId;
      paired.add(leg.index);
      paired.add(match.index);
    });
    return legs;
  };

  window.portfolioFlowTools = {analyze, positionTransfers};

  const previousReconstruct = reconstruct;
  reconstruct = records => {
    const legs = positionTransfers(records);
    if (!legs.length) return previousReconstruct(records);

    const statedUnitCost = leg => {
      const fields = leg.record.fields || {};
      const quantity = Math.abs(leg.quantity);
      const total = n(fields.costBasisMoney || fields.costBasis || fields.positionAmount);
      if (Number.isFinite(total) && quantity) return Math.abs(total / quantity);
      const perUnit = n(fields.costBasisPrice || fields.transferPrice);
      return Number.isFinite(perUnit) ? Math.abs(perUnit) : NaN;
    };

    const lots = new Map();
    const lotKey = item => `${item.broker}\u0000${item.account}\u0000${item.symbol}\u0000${item.currency}`;
    const addLot = (key, quantity, unitCost) => {
      if (!lots.has(key)) lots.set(key, []);
      lots.get(key).push({quantity, unitCost});
    };
    const consumeLots = (key, quantity) => {
      const queue = lots.get(key) || [];
      let remaining = quantity;
      let cost = 0;
      let known = true;
      while (remaining > 1e-9 && queue.length) {
        const used = Math.min(remaining, queue[0].quantity);
        if (Number.isFinite(queue[0].unitCost)) cost += used * queue[0].unitCost;
        else known = false;
        queue[0].quantity -= used;
        remaining -= used;
        if (queue[0].quantity < 1e-9) queue.shift();
      }
      if (remaining > 1e-9) known = false;
      return known && quantity ? cost / quantity : NaN;
    };

    const tradeEvents = records.flatMap(record => {
      const type = String(record.type || '').toLowerCase();
      if (!['buy', 'sell'].includes(type) || !record.symbol) return [];
      return [{
        kind: 'trade',
        date: String(record.date),
        broker: String(record.broker || 'Unknown'),
        account: record.fields?.statementSlot || record.fields?.accountLabel || 'Default',
        symbol: String(record.symbol),
        currency: String(record.currency || ''),
        quantity: (type === 'buy' ? 1 : -1) * Math.abs(n(record.quantity)),
        unitCost: n(record.fields?.tradePrice)
      }];
    });
    const events = [...tradeEvents, ...legs.map(leg => ({...leg, kind: 'transfer'}))].sort((a, b) => String(a.date).localeCompare(String(b.date)) || ((a.quantity < 0 ? 0 : 1) - (b.quantity < 0 ? 0 : 1)));
    const pairCosts = new Map();
    const legCosts = new Map();
    events.forEach(event => {
      const quantity = Math.abs(event.quantity);
      if (!Number.isFinite(quantity) || quantity === 0) return;
      const key = lotKey(event);
      if (event.quantity < 0) {
        const unitCost = consumeLots(key, quantity);
        if (event.kind === 'transfer') {
          event.unitCost = Number.isFinite(statedUnitCost(event)) ? statedUnitCost(event) : unitCost;
          if (Number.isFinite(event.unitCost)) legCosts.set(event.index, event.unitCost);
          if (event.pairId && Number.isFinite(event.unitCost)) pairCosts.set(event.pairId, event.unitCost);
        }
      } else {
        let unitCost = event.unitCost;
        if (event.kind === 'transfer') unitCost = statedUnitCost(event) || pairCosts.get(event.pairId);
        addLot(key, quantity, unitCost);
        if (event.kind === 'transfer') {
          event.unitCost = unitCost;
          if (Number.isFinite(unitCost)) legCosts.set(event.index, unitCost);
        }
      }
    });

    const syntheticTransfers = legs.map(leg => {
      const unitCost = legCosts.get(leg.index);
      return {
        ...leg.record,
        type: leg.quantity > 0 ? 'Buy' : 'Sell',
        quantity: Math.abs(leg.quantity),
        fee: 0,
        fields: {
          ...(leg.record.fields || {}),
          tradePrice: Number.isFinite(unitCost) ? unitCost : '',
          buySell: leg.quantity > 0 ? 'Buy' : 'Sell',
          quantity: Math.abs(leg.quantity),
          positionTransfer: true
        }
      };
    });
    const result = previousReconstruct([...records, ...syntheticTransfers]);
    result.warnings.push(`${legs.length} position transfer ${legs.length === 1 ? 'leg was' : 'legs were'} applied chronologically with trades and snapshots.`);
    return result;
  };

  const scopedRecords = () => {
    const active = document.querySelector('#analytics [data-dashboard-account][aria-pressed="true"], #analytics [data-performance-account][aria-pressed="true"]');
    const selected = active?.dataset.dashboardAccount || active?.dataset.performanceAccount || 'all';
    if (selected === 'all') return imported;
    return imported.filter(record => `${record.broker}|${record.fields?.accountLabel || record.fields?.statementSlot || 'Default'}` === selected);
  };

  const previousModel = analyticsModel;
  analyticsModel = range => {
    const model = previousModel(range);
    const dates = model.dates || [];
    const portfolio = model.portfolio || [];
    if (dates.length < 2) return model;

    const flowAnalysis = analyze(scopedRecords());
    const flows = flowAnalysis.twrFlows.slice().sort((left, right) => left.date.localeCompare(right.date));
    let flowIndex = 0;
    while (flowIndex < flows.length && flows[flowIndex].date <= dates[0]) flowIndex += 1;
    const pr = dates.slice(1).map((date, index) => {
      const previous = portfolio[index];
      const current = portfolio[index + 1];
      let intervalFlow = 0;
      while (flowIndex < flows.length && flows[flowIndex].date <= date) {
        intervalFlow += flows[flowIndex].amount;
        flowIndex += 1;
      }
      const result = (current - intervalFlow) / previous - 1;
      return Number.isFinite(result) && result > -1 ? result : NaN;
    });
    const performance = [100];
    pr.forEach(value => performance.push(Number.isFinite(value) ? performance.at(-1) * (1 + value) : NaN));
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
      const first = adjusted.find(Number.isFinite);
      const last = [...adjusted].reverse().find(Number.isFinite);
      const cagr = years > 0 && first > 0 && last > 0 ? (last / first) ** (1 / years) - 1 : NaN;
      const total = first > 0 && last > 0 ? last / first - 1 : NaN;
      return [pct(cagr), pct(finite.length > 1 ? sd(finite) * Math.sqrt(252) : NaN), num(finite.length > 1 ? (avg(finite) - rf) / sd(finite) * Math.sqrt(252) : NaN), pct(drawdowns.length ? Math.min(...drawdowns) : NaN), pct(total)];
    };
    return {...model, pr, rd: dates.slice(1), performance, pv, ddSeries, metric, flowAdjusted: true, flowAnalysis};
  };
})();
