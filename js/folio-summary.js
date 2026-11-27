(() => {
  const navigation = document.getElementById('pageNav');
  const overviewButton = navigation?.querySelector('[data-page="Overview"]');
  if (!navigation || !overviewButton) return;

  const summaryButton = document.createElement('button');
  summaryButton.type = 'button';
  summaryButton.dataset.page = 'Folio Summary';
  summaryButton.innerHTML = '▤ &nbsp; Folio Summary';
  overviewButton.after(summaryButton);

  const section = document.createElement('section');
  section.id = 'folioSummary';
  section.hidden = true;
  document.getElementById('charts')?.after(section);

  let selectedAccount = 'all';
  const accountKey = record => `${record.broker || 'Unknown'}|${String(record.fields?.accountLabel || record.fields?.statementSlot || 'Default')}`;
  const accountLabel = key => {
    const [broker, ...parts] = key.split('|');
    const slot = parts.join('|');
    const record = imported.find(item => accountKey(item) === key);
    const label = record?.fields?.accountLabel || (slot === 'Default' ? 'Default' : `Account ${slot}`);
    return `${broker} · ${label}`;
  };
  const finiteSum = values => values.filter(Number.isFinite).reduce((total, value) => total + value, 0);
  const valueClass = value => !Number.isFinite(value) ? '' : value < 0 ? 'summary-negative' : 'summary-positive';
  const percent = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%` : '—';
  const allocationPercent = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';

  const createDatedLookup = series => {
    const entries = Object.entries(series || {}).sort((left, right) => left[0].localeCompare(right[0]));
    return date => {
      let low = 0;
      let high = entries.length - 1;
      let match = -1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        if (entries[middle][0] <= date) { match = middle; low = middle + 1; }
        else high = middle - 1;
      }
      return match >= 0 ? n(entries[match][1]) : NaN;
    };
  };

  const createFxResolver = records => {
    const history = new Map();
    records.forEach(record => {
      const currency = String(record.currency || record.fields?.fromCurrency || '').toUpperCase();
      let rate = n(record.fields?.fxRateToBase);
      if (record.type === 'ConversionRate' && record.fields?.toCurrency === 'EUR') rate = n(record.fields?.rate);
      if (!currency || !(rate > 0)) return;
      if (!history.has(currency)) history.set(currency, []);
      history.get(currency).push([day(record.date), rate]);
    });
    history.forEach(entries => entries.sort((left, right) => left[0].localeCompare(right[0])));
    const uploaded = new Map();
    const historicalLookup = new Map([...history].map(([currency, entries]) => [currency, createDatedLookup(Object.fromEntries(entries))]));
    return (currency, date, directRate = NaN) => {
      currency = String(currency || '').toUpperCase();
      if (currency === 'EUR') return 1;
      if (directRate > 0) return directRate;
      if (!uploaded.has(currency)) uploaded.set(currency, createDatedLookup(prices[`FX:${currency}`] || {}));
      const uploadedRate = uploaded.get(currency)(date);
      if (uploadedRate > 0) return uploadedRate;
      return historicalLookup.get(currency)?.(date) ?? NaN;
    };
  };

  const navModel = records => {
    const reconstruction = reconstruct(records);
    let nav = {};
    reconstruction.nav.forEach(record => {
      if (record.currency !== 'EUR' || !(n(record.fields.total) > 0)) return;
      const date = day(record.date);
      nav[date] = (nav[date] || 0) + n(record.fields.total);
    });
    if (selectedAccount === 'all' && prices.NAV) nav = prices.NAV;
    const dates = Object.keys(nav).sort();
    const portfolio = dates.map(date => nav[date]);
    const flowAnalysis = window.portfolioFlowTools?.analyze(records) || {twrFlows: [], externalFlows: []};
    const flows = flowAnalysis.twrFlows.slice().sort((left, right) => left.date.localeCompare(right.date));
    let flowIndex = 0;
    while (flowIndex < flows.length && flows[flowIndex].date <= dates[0]) flowIndex += 1;
    const returns = dates.slice(1).map((date, index) => {
      let intervalFlow = 0;
      while (flowIndex < flows.length && flows[flowIndex].date <= date) {
        intervalFlow += flows[flowIndex].amount;
        flowIndex += 1;
      }
      const result = (portfolio[index + 1] - intervalFlow) / portfolio[index] - 1;
      return Number.isFinite(result) && result > -1 ? result : NaN;
    });
    const performance = [100];
    returns.forEach(value => performance.push(Number.isFinite(value) ? performance.at(-1) * (1 + value) : performance.at(-1)));
    return {reconstruction, nav, dates, portfolio, returns, performance, flowAnalysis};
  };

  const currentHoldings = (reconstruction, resolveFx) => {
    const lastDate = Object.keys(prices.NAV || {}).sort().at(-1) || day(new Date().toISOString());
    const positions = reconstruction.positions.map(position => {
      const symbol = String(position.symbol || '').toUpperCase();
      const series = prices[symbol] || {};
      const priceDate = Object.keys(series).sort().at(-1);
      const uploadedPrice = n(series[priceDate]);
      const localValue = uploadedPrice > 0 ? uploadedPrice * position.units : Number.isFinite(position.value) ? position.value : position.last * position.units;
      const rate = resolveFx(position.c, priceDate || lastDate);
      const value = localValue * rate;
      const cost = position.cost * rate;
      return {
        symbol: position.symbol,
        units: position.units,
        price: uploadedPrice > 0 ? uploadedPrice : Number.isFinite(position.value) && position.units ? position.value / position.units : position.last,
        value,
        cost,
        pnl: value - cost,
        currency: position.c
      };
    }).filter(item => Number.isFinite(item.value));
    const grouped = new Map();
    positions.forEach(position => {
      const key = String(position.symbol || '').toUpperCase();
      if (!grouped.has(key)) grouped.set(key, {
        symbol: position.symbol,
        units: 0,
        value: 0,
        cost: 0,
        costComplete: true,
        currencies: new Set(),
        prices: []
      });
      const item = grouped.get(key);
      item.units += position.units;
      item.value += position.value;
      if (Number.isFinite(position.cost)) item.cost += position.cost;
      else item.costComplete = false;
      item.currencies.add(position.currency);
      if (Number.isFinite(position.price)) item.prices.push(position.price);
    });
    return [...grouped.values()].map(item => ({
      symbol: item.symbol,
      units: item.units,
      value: item.value,
      cost: item.costComplete ? item.cost : NaN,
      pnl: item.costComplete ? item.value - item.cost : NaN,
      currency: [...item.currencies].join(', '),
      price: item.currencies.size === 1 ? item.prices[0] : NaN
    })).sort((left, right) => right.value - left.value);
  };

  const feeTotal = (records, resolveFx) => finiteSum(records.map(record => {
    const type = String(record.type || record.fields?.type || '');
    const explicit = /fee|commission|tax|duty|charge|levy/i.test(type);
    let amount = explicit ? Math.abs(n(record.amount)) : Math.abs(n(record.fee));
    if (!(amount > 0)) amount = Math.abs(n(record.fields?.ibCommission));
    if (!(amount > 0)) return NaN;
    const currency = explicit ? record.currency : record.fields?.ibCommissionCurrency || record.currency;
    return amount * resolveFx(currency, day(record.date), n(record.fields?.fxRateToBase));
  }));

  const horizonRows = model => {
    if (model.dates.length < 2) return [];
    const end = model.dates.at(-1);
    const endDate = new Date(`${end}T00:00:00Z`);
    const periods = [
      ['Current month', `${end.slice(0, 7)}-01`],
      ['YTD', `${end.slice(0, 4)}-01-01`],
      ['1 year', new Date(Date.UTC(endDate.getUTCFullYear() - 1, endDate.getUTCMonth(), endDate.getUTCDate())).toISOString().slice(0, 10)],
      ['2 years', new Date(Date.UTC(endDate.getUTCFullYear() - 2, endDate.getUTCMonth(), endDate.getUTCDate())).toISOString().slice(0, 10)],
      ['5 years', new Date(Date.UTC(endDate.getUTCFullYear() - 5, endDate.getUTCMonth(), endDate.getUTCDate())).toISOString().slice(0, 10)],
      ['Since start', model.dates[0]]
    ];
    const benchmarkAt = createDatedLookup(prices['^GSPC'] || {});
    const benchmarkEnd = benchmarkAt(end);
    return periods.map(([label, cutoff]) => {
      const index = Math.max(0, model.dates.findIndex(date => date >= cutoff));
      const value = model.performance.at(-1) / model.performance[index] - 1;
      const benchmarkStart = benchmarkAt(model.dates[index]);
      const benchmarkReturn = benchmarkEnd > 0 && benchmarkStart > 0 ? benchmarkEnd / benchmarkStart - 1 : NaN;
      return [label, value, benchmarkReturn];
    });
  };

  const growthChart = model => {
    if (model.dates.length < 2) return '<div class="summary-empty">Import dated NAV history to build the return chart.</div>';
    const series = [['Portfolio', model.performance]];
    ['^GSPC', 'QQQ', 'SMH', 'GLD'].forEach(key => {
      const source = prices[key];
      if (!source) return;
      const valueAt = createDatedLookup(source);
      const values = model.dates.map(valueAt);
      if (!values.every(value => value > 0)) return;
      series.push([key === '^GSPC' ? 'SPY / ^GSPC' : key, values.map(value => value / values[0] * 100)]);
    });
    return plot('Portfolio return since statement start', series, model.dates, value => `${(value / 100).toFixed(2)}×`);
  };

  const render = () => {
    const accountKeys = [...new Set(imported.filter(record => record.fields?.accountLabel || record.fields?.statementSlot).map(accountKey))].sort();
    if (selectedAccount !== 'all' && !accountKeys.includes(selectedAccount)) selectedAccount = 'all';
    const records = selectedAccount === 'all' ? imported : imported.filter(record => accountKey(record) === selectedAccount);
    const model = navModel(records);
    const resolveFx = createFxResolver(records);
    const holdings = currentHoldings(model.reconstruction, resolveFx);
    const holdingsValue = finiteSum(holdings.map(item => item.value));
    const holdingsCost = finiteSum(holdings.map(item => item.cost));
    const fees = feeTotal(records, resolveFx);
    const start = model.portfolio[0];
    const end = model.portfolio.at(-1);
    const netFlows = model.dates.length ? finiteSum(model.flowAnalysis.externalFlows.filter(flow => flow.date > model.dates[0] && flow.date <= model.dates.at(-1)).map(flow => flow.amount)) : NaN;
    const investment = Number.isFinite(start) ? start + netFlows : holdingsCost;
    const absoluteReturn = Number.isFinite(start) && Number.isFinite(end) ? end - start - netFlows : holdingsValue - holdingsCost;
    const maxPnl = Math.max(...holdings.map(item => Math.abs(item.pnl)).filter(Number.isFinite), 1);
    const holdingsTotal = finiteSum(holdings.map(item => Math.abs(item.value))) || 1;

    section.innerHTML = `
      <div class="global-account-filter summary-account-filter">
        <div><span class="eyebrow">Portfolio scope</span><strong>Account</strong></div>
        <div class="global-account-buttons">
          <button type="button" data-summary-account="all" aria-pressed="${selectedAccount === 'all'}">All accounts</button>
          ${accountKeys.map(key => `<button type="button" data-summary-account="${esc(key)}" aria-pressed="${selectedAccount === key}">${esc(accountLabel(key))}</button>`).join('')}
        </div>
      </div>
      <div class="summary-grid">
        <article class="card summary-panel summary-panel-wide">
          <h2>Investment summary</h2>
          <div class="summary-investment">
            <article><span>Total investment</span><strong>${euro(investment)}</strong></article>
            <article><span>Total return</span><strong class="${valueClass(absoluteReturn)}">${euro(absoluteReturn)}</strong></article>
            <article><span>Total fees</span><strong>${euro(fees)}</strong></article>
          </div>
        </article>
        <article class="card summary-panel summary-panel-wide"><h2>Portfolio return</h2><p class="summary-panel-subtitle">Growth of €1 from the first NAV observation.</p>${growthChart(model)}</article>
        <article class="card summary-panel summary-panel-wide">
          <h2>Current holdings</h2><p class="summary-panel-subtitle">Latest open positions combined by ticker and ordered by market value.</p>
          <div class="summary-table-wrap"><table><thead><tr><th>Ticker</th><th>Weight</th><th>Value EUR</th><th>Units</th><th>Price</th><th>P&amp;L</th><th>Unrealized</th></tr></thead><tbody>${holdings.map(item => `<tr><td><strong>${esc(item.symbol)}</strong></td><td>${allocationPercent(item.value / holdingsTotal)}</td><td>${euro(item.value)}</td><td>${num(item.units)}</td><td>${num(item.price)} ${esc(item.currency)}</td><td class="${valueClass(item.pnl)}">${euro(item.pnl)}</td><td class="${valueClass(item.pnl)}">${percent(item.cost ? item.pnl / Math.abs(item.cost) : NaN)}</td></tr>`).join('') || '<tr><td colspan="7">No valued open positions.</td></tr>'}</tbody></table></div>
        </article>
        <article class="card summary-panel"><h2>Top 10 holdings by P&amp;L</h2><p class="summary-panel-subtitle">Unrealized result for currently open positions.</p><div class="summary-bars">${holdings.filter(item => Number.isFinite(item.pnl)).sort((left, right) => right.pnl - left.pnl).slice(0, 10).map(item => `<div class="summary-bar-row"><strong>${esc(item.symbol)}</strong><div class="summary-bar-track"><span class="summary-bar-fill ${item.pnl < 0 ? 'loss' : ''}" style="--summary-bar-width:${Math.max(3, Math.abs(item.pnl) / maxPnl * 100).toFixed(1)}%"></span></div><strong class="${valueClass(item.pnl)}">${euro(item.pnl)}</strong></div>`).join('') || '<div class="summary-empty">No valued holdings.</div>'}</div></article>
        <article class="card summary-panel"><h2>Horizon returns</h2><p class="summary-panel-subtitle">Cash-flow-adjusted portfolio return compared with GSPC.</p><div class="summary-table-wrap"><table><thead><tr><th>Period</th><th>Portfolio</th><th>GSPC</th></tr></thead><tbody>${horizonRows(model).map(([label, value, benchmark]) => `<tr><td>${label}</td><td class="${valueClass(value)}">${percent(value)}</td><td class="${valueClass(benchmark)}">${percent(benchmark)}</td></tr>`).join('') || '<tr><td colspan="3">NAV history unavailable.</td></tr>'}</tbody></table></div></article>
      </div>`;
    section.querySelectorAll('[data-summary-account]').forEach(button => button.addEventListener('click', () => {
      selectedAccount = button.dataset.summaryAccount;
      render();
    }));
  };

  const hideApplicationPages = () => {
    ['holdings', 'transactions', 'analytics', 'homeAnalytics', 'brokerImports', 'dividends', 'warnings', 'assetPerformance'].forEach(id => {
      const element = document.getElementById(id);
      if (element) element.hidden = true;
    });
  };

  summaryButton.addEventListener('click', () => {
    document.querySelector('nav .active')?.classList.remove('active');
    summaryButton.classList.add('active');
    document.getElementById('title').textContent = 'Folio Summary';
    document.getElementById('metrics').style.display = 'none';
    document.getElementById('charts').style.display = 'none';
    hideApplicationPages();
    render();
    section.hidden = false;
    window.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  });

  navigation.querySelectorAll('button:not([data-page="Folio Summary"])').forEach(button => button.addEventListener('click', () => {
    section.hidden = true;
  }));

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    if (!section.hidden) render();
  };
})();
