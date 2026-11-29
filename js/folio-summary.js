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
      if (record.fields?.baseCurrency && record.fields.baseCurrency !== 'EUR') rate = NaN;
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
      if (!uploaded.has(currency)) uploaded.set(currency, createDatedLookup(portfolioPrices()[`FX:${currency}`] || {}));
      const uploadedRate = uploaded.get(currency)(date);
      if (uploadedRate > 0) return uploadedRate;
      return historicalLookup.get(currency)?.(date) ?? NaN;
    };
  };

  const navModel = (records, account) => {
    const reconstruction = reconstruct(records);
    const prices = portfolioPrices();
    let nav = accountNavSeries(reconstruction, records);
    if (account === 'all' && prices.NAV) nav = prices.NAV;
    const dates = Object.keys(nav).sort();
    const portfolio = dates.map(date => nav[date]);
    const flowAnalysis = window.portfolioFlowTools.analyze(fullLedger(records), {account});
    const metrics = window.portfolioFlowTools.performanceForNav(dates, portfolio, flowAnalysis);
    return {reconstruction, nav, dates, portfolio, ...metrics};
  };

  const currentHoldings = reconstruction => {
    const rates = valuationRates(portfolioLedger());
    const positions = reconstruction.positions.map(position => {
      const valued = valuePosition(position, rates);
      return {symbol: position.symbol, units: position.units, price: valued.mark, value: valued.base,
        cost: valued.baseCost, pnl: positionPnl(valued), currency: position.c};
    });
    const grouped = new Map();
    positions.forEach(position => {
      const key = String(position.symbol || '').toUpperCase();
      if (!grouped.has(key)) grouped.set(key, {
        symbol: position.symbol,
        units: 0,
        value: 0,
        cost: 0,
        pnl: 0,
        costComplete: true,
        currencies: new Set(),
        prices: []
      });
      const item = grouped.get(key);
      item.units += position.units;
      item.value += position.value;
      item.pnl += position.pnl;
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
      pnl: item.pnl,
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
    const directRate = record.fields?.baseCurrency && record.fields.baseCurrency !== 'EUR' ? NaN : n(record.fields?.fxRateToBase);
    return amount * resolveFx(currency, day(record.date), directRate);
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
    const restart = model.segmentStarts.lastIndexOf(true);
    if (restart > 0) periods.push(['Since restart', model.dates[restart]]);
    const benchmarkAt = createDatedLookup(portfolioPrices()['^GSPC'] || {});
    const benchmarkEnd = benchmarkAt(end);
    const rows = periods.map(([label, cutoff]) => {
      const index = Math.max(0, model.dates.findIndex(date => date >= cutoff));
      const value = index < restart || !model.fundedPeriods.slice(index).some(Boolean)
        ? NaN : model.performance.at(-1) / model.performance[index] - 1;
      const benchmarkStart = benchmarkAt(model.dates[index]);
      const benchmarkReturn = benchmarkEnd > 0 && benchmarkStart > 0 ? benchmarkEnd / benchmarkStart - 1 : NaN;
      return [label, value, benchmarkReturn];
    });
    if (restart > 0) {
      const prior = window.portfolioFlowTools.lastMeasuredSpan(model.performance, model.segmentStarts, model.fundedPeriods, restart - 1);
      if (prior) {
        const before = benchmarkAt(model.dates[prior.start]);
        const after = benchmarkAt(model.dates[prior.end]);
        rows.push(['Before restart', prior.cumulative, before > 0 && after > 0 ? after / before - 1 : NaN]);
      }
    }
    return rows;
  };

  const growthChart = model => {
    if (model.dates.length < 2) return '<div class="summary-empty">Import dated NAV history to build the return chart.</div>';
    const series = [['Portfolio', model.performance, model.segmentStarts]];
    ['^GSPC', 'QQQ', 'SMH', 'GLD'].forEach(key => {
      const source = portfolioPrices()[key];
      if (!source) return;
      const valueAt = createDatedLookup(source);
      const values = model.dates.map(valueAt);
      if (!values.every(value => value > 0)) return;
      series.push([key === '^GSPC' ? 'SPY / ^GSPC' : key, values.map(value => value / values[0] * 100)]);
    });
    return plot('Portfolio return since statement start', series, model.dates, value => Number.isFinite(value) ? `${(value / 100).toFixed(2)}×` : '—');
  };

  const render = () => {
    const records = portfolioRecords();
    const model = navModel(records, portfolioAccount);
    const resolveFx = createFxResolver(fullLedger(records));
    const holdings = currentHoldings(model.reconstruction);
    const holdingsValue = sum(holdings.map(item => item.value));
    const holdingsPnl = sum(holdings.map(item => item.pnl));
    const hasFundValuation = records.every(record => record.broker === mfCentralBroker) &&
      model.reconstruction.positions.some(position => position.confirmed && position.mfPortfolioDetails);
    const fees = feeTotal(records, resolveFx);
    const start = model.portfolio[0];
    const missingTransferValue = !Number.isFinite(model.netFlow);
    const currentNav = model.portfolio.at(-1) ?? (hasFundValuation ? holdingsValue : NaN);
    const absoluteReturn = model.dates.length > 1 ? model.pnl : model.dates.length ? NaN : holdingsPnl;
    const maxPnl = Math.max(...holdings.map(item => Math.abs(item.pnl)).filter(Number.isFinite), 1);
    const holdingsTotal = finiteSum(holdings.map(item => Math.abs(item.value))) || 1;

    section.innerHTML = `
      <div class="summary-grid">
        <article class="card summary-panel summary-panel-wide">
          <h2>Investment summary</h2>
          ${missingTransferValue ? '<p class="summary-panel-subtitle">A transfer in this period is missing a market value or exchange rate.</p>' : ''}
          ${model.dates.length > 1 && !missingTransferValue ? `<p class="summary-panel-subtitle">Net contributions including transfers ${euro(model.netFlow)}</p>` : ''}
          <div class="summary-investment">
            <article><span>Current NAV</span><strong>${euro(currentNav)}</strong>${model.dates.length ? `<small>As of ${esc(model.dates.at(-1))}</small>` : ''}</article>
            <article><span>${Number.isFinite(start) ? 'Return over statement period' : 'Unrealized P&L'}</span><strong class="${valueClass(absoluteReturn)}">${euro(absoluteReturn)}</strong></article>
            <article><span>Total fees</span><strong>${euro(fees)}</strong></article>
          </div>
        </article>
        <article class="card summary-panel summary-panel-wide"><h2>Portfolio return</h2><p class="summary-panel-subtitle">${model.segmentStarts.includes(true) ? 'Growth of €1 within each linked span. The chart restarts after an interruption.' : 'Growth of €1 from the first NAV observation.'}</p>${growthChart(model)}</article>
        <article class="card summary-panel summary-panel-wide">
          <h2>Current holdings</h2><p class="summary-panel-subtitle">Unrealized P&amp;L uses the original cost basis, including any basis carried in with transferred shares.</p>
          <div class="summary-table-wrap"><table><thead><tr><th>Ticker</th><th>Weight</th><th>Value EUR</th><th>Units</th><th>Price</th><th>P&amp;L</th><th>Unrealized</th></tr></thead><tbody>${holdings.map(item => `<tr><td><strong>${esc(item.symbol)}</strong></td><td>${allocationPercent(item.value / holdingsTotal)}</td><td>${euro(item.value)}</td><td>${num(item.units)}</td><td>${num(item.price)} ${esc(item.currency)}</td><td class="${valueClass(item.pnl)}">${euro(item.pnl)}</td><td class="${valueClass(item.pnl)}">${percent(item.cost ? item.pnl / Math.abs(item.cost) : NaN)}</td></tr>`).join('') || '<tr><td colspan="7">No valued open positions.</td></tr>'}</tbody></table></div>
        </article>
        <article class="card summary-panel"><h2>Top 10 holdings by P&amp;L</h2><p class="summary-panel-subtitle">Unrealized result for currently open positions.</p><div class="summary-bars">${holdings.filter(item => Number.isFinite(item.pnl)).sort((left, right) => right.pnl - left.pnl).slice(0, 10).map(item => `<div class="summary-bar-row"><strong>${esc(item.symbol)}</strong><div class="summary-bar-track"><span class="summary-bar-fill ${item.pnl < 0 ? 'loss' : ''}" style="--summary-bar-width:${Math.max(3, Math.abs(item.pnl) / maxPnl * 100).toFixed(1)}%"></span></div><strong class="${valueClass(item.pnl)}">${euro(item.pnl)}</strong></div>`).join('') || '<div class="summary-empty">No valued holdings.</div>'}</div></article>
        <article class="card summary-panel"><h2>Horizon returns</h2><p class="summary-panel-subtitle">Cash-flow-adjusted portfolio return compared with GSPC.</p><div class="summary-table-wrap"><table><thead><tr><th>Period</th><th>Portfolio</th><th>GSPC</th></tr></thead><tbody>${horizonRows(model).map(([label, value, benchmark]) => `<tr><td>${label}</td><td class="${valueClass(value)}">${percent(value)}</td><td class="${valueClass(benchmark)}">${percent(benchmark)}</td></tr>`).join('') || '<tr><td colspan="3">NAV history unavailable.</td></tr>'}</tbody></table></div></article>
      </div>`;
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
    withPortfolioRender(render);
    section.hidden = false;
    window.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  });

  navigation.querySelectorAll('button:not([data-page="Folio Summary"])').forEach(button => button.addEventListener('click', () => {
    section.hidden = true;
  }));

  const previousRefresh = refresh;
  document.addEventListener('portfolioaccountchange', () => {
    if (!section.hidden) render();
  });
  refresh = () => {
    previousRefresh();
    if (!section.hidden) render();
  };
})();
