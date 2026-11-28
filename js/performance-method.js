(() => {
  let returnMethod = 'mwr';
  const previousRender = renderAnalyticsExperience;

  const flowAnalysis = account => {
    const records = recordsForAccount(imported, account || 'all');
    if (window.portfolioFlowTools) return window.portfolioFlowTools.analyze(records);
    const fxHistory = new Map();
    records.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(record => {
      const currency = String(record.currency || record.fields?.fromCurrency || '').toUpperCase();
      let rate = n(record.fields?.fxRateToBase);
      if (record.type === 'ConversionRate' && record.fields?.toCurrency === 'EUR') rate = n(record.fields?.rate);
      if (currency && rate > 0) {
        if (!fxHistory.has(currency)) fxHistory.set(currency, []);
        fxHistory.get(currency).push([day(record.date), rate]);
      }
    });

    const rateAt = (currency, date) => {
      currency = String(currency || '').toUpperCase();
      if (currency === 'EUR') return 1;
      const uploaded = prices[`FX:${currency}`] || {};
      const uploadedDate = Object.keys(uploaded).filter(value => value <= date).sort().at(-1);
      const uploadedRate = n(uploaded[uploadedDate]);
      if (uploadedRate > 0) return uploadedRate;
      return (fxHistory.get(currency) || []).filter(([value]) => value <= date).at(-1)?.[1];
    };

    const externalFlows = records.flatMap(record => {
      const type = String(record.type || '');
      const deposit = /deposit/i.test(type);
      const withdrawal = /withdrawal/i.test(type);
      if (!deposit && !withdrawal) return [];
      const date = day(record.date);
      let amount = n(record.amount);
      let rate = n(record.fields?.fxRateToBase);
      if (!(rate > 0)) rate = rateAt(record.currency, date);
      if (!Number.isFinite(amount) || !(rate > 0)) return [];
      if (deposit && !withdrawal) amount = Math.abs(amount);
      if (withdrawal && !deposit) amount = -Math.abs(amount);
      return [{date, amount: amount * rate}];
    });
    return {externalFlows, unresolvedDates: []};
  };

  const performanceFlows = (from, to, account) => {
    const {externalFlows, unresolvedDates} = flowAnalysis(account);
    const unresolved = unresolvedDates.map(date => ({date, amount: NaN}));
    return [...externalFlows, ...unresolved].filter(flow => flow.date > from && flow.date <= to);
  };

  const modifiedDietz = (dates, values, flows, startIndex, endIndex) => {
    if (endIndex <= startIndex || !Number.isFinite(values[startIndex]) || !Number.isFinite(values[endIndex])) return NaN;
    const startTime = Date.parse(dates[startIndex]);
    const endTime = Date.parse(dates[endIndex]);
    const duration = endTime - startTime;
    if (!(duration > 0)) return NaN;
    const periodFlows = flows.filter(flow => flow.date > dates[startIndex] && flow.date <= dates[endIndex]);
    const netFlow = periodFlows.reduce((total, flow) => total + flow.amount, 0);
    const weightedFlow = periodFlows.reduce((total, flow) => {
      const weight = (endTime - Date.parse(flow.date)) / duration;
      return total + weight * flow.amount;
    }, 0);
    const denominator = values[startIndex] + weightedFlow;
    return denominator > 0 ? (values[endIndex] - values[startIndex] - netFlow) / denominator : NaN;
  };

  const moneyWeightedReturn = (dates, values, flows, startIndex, endIndex) => {
    if (endIndex <= startIndex || !Number.isFinite(values[startIndex]) || !Number.isFinite(values[endIndex])) return NaN;
    const startDate = dates[startIndex];
    const endDate = dates[endIndex];
    if (flows.some(flow => !Number.isFinite(flow.amount) && flow.date > startDate && flow.date <= endDate)) return NaN;
    const startTime = Date.parse(startDate);
    const endTime = Date.parse(endDate);
    const years = (endTime - startTime) / 31557600000;
    if (!(years > 0) || !(values[startIndex] >= 0) || !(values[endIndex] >= 0)) return NaN;

    const cashFlows = new Map([[startDate, -values[startIndex]], [endDate, values[endIndex]]]);
    flows
      .filter(flow => flow.date > startDate && flow.date <= endDate && Number.isFinite(flow.amount))
      .forEach(flow => cashFlows.set(flow.date, (cashFlows.get(flow.date) || 0) - flow.amount));
    const entries = [...cashFlows].filter(([, amount]) => Math.abs(amount) >= .005).sort(([a], [b]) => a.localeCompare(b));
    if (!entries.length) return 0;
    if (!entries.some(([, amount]) => amount < 0)) return NaN;
    if (!entries.some(([, amount]) => amount > 0)) {
      if (values[endIndex] === 0 && entries.some(([date]) => date < endDate)) return -1;
      return modifiedDietz(dates, values, flows, startIndex, endIndex);
    }
    const timedEntries = entries.map(([date, amount]) => [(Date.parse(date) - startTime) / 31557600000, amount]);
    const valueAt = rate => {
      const logRate = Math.log1p(rate);
      return timedEntries.reduce((total, [elapsed, amount]) => total + amount * Math.exp(-logRate * elapsed), 0);
    };

    let low = -.999999;
    let high = 1;
    let lowValue = valueAt(low);
    let highValue = valueAt(high);
    while (Number.isFinite(highValue) && Math.sign(lowValue) === Math.sign(highValue) && high < 1e7) {
      high = high * 2 + 1;
      highValue = valueAt(high);
    }
    if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || Math.sign(lowValue) === Math.sign(highValue)) {
      return modifiedDietz(dates, values, flows, startIndex, endIndex);
    }
    for (let iteration = 0; iteration < 55; iteration += 1) {
      const middle = (low + high) / 2;
      const middleValue = valueAt(middle);
      if (Math.abs(middleValue) < 1e-8 || middle === low || middle === high) {
        return Math.expm1(Math.log1p(middle) * years);
      }
      if (Math.sign(lowValue) === Math.sign(middleValue)) {
        low = middle;
        lowValue = middleValue;
      } else {
        high = middle;
      }
    }
    const annualized = (low + high) / 2;
    return annualized > -1 ? Math.expm1(Math.log1p(annualized) * years) : NaN;
  };

  const mwrModel = (analytics, flows) => {
    const dates = analytics.dates;
    const values = analytics.portfolio;
    const performance = values.map((_, index) => index ? 100 * (1 + moneyWeightedReturn(dates, values, flows, 0, index)) : 100);
    const returns = performance.slice(1).map((value, index) => value / performance[index] - 1);
    const monthlyReturns = Array(returns.length).fill(0);
    const monthIntervals = new Map();
    dates.slice(1).forEach((date, intervalIndex) => {
      const month = date.slice(0, 7);
      if (!monthIntervals.has(month)) monthIntervals.set(month, []);
      monthIntervals.get(month).push(intervalIndex);
    });
    monthIntervals.forEach(intervals => {
      const first = intervals[0];
      const last = intervals.at(-1);
      monthlyReturns[last] = moneyWeightedReturn(dates, values, flows, first, last + 1);
    });
    return {performance, returns, monthlyReturns};
  };

  const totalReturn = values => {
    return values.length > 1 && values[0] !== 0 ? pct(values.at(-1) / values[0] - 1) : '—';
  };

  const feeRate = (record, currency) => {
    currency = String(currency || '').toUpperCase();
    if (currency === 'EUR') return 1;
    const direct = n(record.fields?.fxRateToBase);
    if (direct > 0 && currency === String(record.currency || '').toUpperCase()) return direct;
    const date = day(record.date);
    const series = prices[`FX:${currency}`] || {};
    const priceDate = Object.keys(series).filter(item => item <= date).sort().at(-1);
    const uploaded = n(series[priceDate]);
    if (uploaded > 0) return uploaded;
    const historical = fullLedger(imported)
      .filter(item => String(item.currency || item.fields?.fromCurrency || '').toUpperCase() === currency && day(item.date) <= date)
      .map(item => n(item.fields?.fxRateToBase || (item.type === 'ConversionRate' && item.fields?.toCurrency === 'EUR' ? item.fields?.rate : NaN)))
      .filter(value => value > 0)
      .at(-1);
    return historical > 0 ? historical : NaN;
  };

  const feeValue = record => {
    const type = String(record.type || record.fields?.type || '');
    const explicitCharge = /fee|commission|tax|duty|charge|levy/i.test(type);
    const rowAmount = Math.abs(n(record.amount));
    const commission = Math.abs(n(record.fee));
    const fieldCommission = Math.abs(n(record.fields?.ibCommission));
    if (explicitCharge && rowAmount > 0) {
      return {amount: rowAmount, currency: record.currency};
    }
    const amount = commission > 0 ? commission : fieldCommission;
    return {amount, currency: record.fields?.ibCommissionCurrency || record.currency};
  };

  const addAbsoluteValueCards = (top, analytics, flows) => {
    if (!top) return;
    top.querySelector('.absolute-value-cards')?.remove();
    const dates = analytics.dates || [];
    const values = analytics.portfolio || [];
    const startDate = dates[0];
    const endDate = dates.at(-1);
    const startValue = values[0];
    const endValue = values.at(-1);
    const netFlows = flows.reduce((total, flow) => total + flow.amount, 0);
    const investment = Number.isFinite(startValue) ? startValue + netFlows : NaN;
    const absoluteReturn = Number.isFinite(startValue) && Number.isFinite(endValue) ? endValue - startValue - netFlows : NaN;
    const feeSummary = recordsForAccount(imported, analytics.accountScope || 'all').reduce((summary, record) => {
      const date = day(record.date);
      if (!startDate || !endDate || date < startDate || date > endDate) return summary;
      const fee = feeValue(record);
      if (!(fee.amount > 0)) return summary;
      summary.entries += 1;
      const rate = feeRate(record, fee.currency);
      if (rate > 0) summary.total += fee.amount * rate;
      else summary.unconverted += 1;
      return summary;
    }, {total: 0, entries: 0, unconverted: 0});
    const cards = document.createElement('div');
    cards.className = 'absolute-value-cards';
    cards.innerHTML = `
      <article class="absolute-value-card"><span>Total investment</span><strong>${euro(investment)}</strong><small>Starting NAV + net external capital</small></article>
      <article class="absolute-value-card"><span>NAV total returns</span><strong class="${absoluteReturn < 0 ? 'negative' : 'positive'}">${euro(absoluteReturn)}</strong><small>Includes income, cash, FX, taxes and costs</small></article>
      <article class="absolute-value-card"><span>Total fees</span><strong>${euro(feeSummary.total)}</strong><small>${feeSummary.entries} fee/tax ${feeSummary.entries === 1 ? 'entry' : 'entries'}${feeSummary.unconverted ? ` · ${feeSummary.unconverted} missing FX` : ''}</small></article>`;
    const selector = top.querySelector('.return-method-selector');
    (selector || top.querySelector('.section-head'))?.after(cards);
  };

  const syncOverviewPerformance = (analytics, performance) => {
    const panel = document.querySelector('#performance .overview-risk-panel');
    if (!panel) return;
    const portfolioMetrics = comparisonMetrics(performance, analytics.dates);
    const benchmarkMetrics = comparisonMetrics(analytics.bv, analytics.common);
    const labels = ['CAGR', 'Annualized volatility', 'Sharpe ratio', 'Sortino ratio', 'Maximum drawdown', 'Wealth multiple'];
    const rows = labels.map((label, index) => [label, portfolioMetrics[index], benchmarkMetrics[index]]);
    rows.splice(1, 0, ['Total return', totalReturn(performance), totalReturn(analytics.bv)]);
    const methodName = returnMethod === 'mwr' ? 'Money-weighted return · XIRR' : 'Cash-flow-adjusted TWR';
    panel.innerHTML = `<div class="overview-risk-head"><div><span class="eyebrow">Risk summary</span><h2>Performance &amp; risk</h2></div><span class="badge">${methodName}</span></div>${table(['Metric', 'Portfolio', '^GSPC'], rows)}`;
  };

  const addMethodSelector = () => {
    const performanceSection = [...document.querySelectorAll('#analytics .report-section')]
      .find(section => section.querySelector('h2')?.textContent === 'Performance');
    if (!performanceSection) return;
    const selector = document.createElement('div');
    selector.className = 'return-method-selector';
    selector.innerHTML = `<div><span class="eyebrow">Return methodology</span><strong>${returnMethod === 'twr' ? 'Time-weighted return' : 'Money-weighted return'}</strong><small data-return-method-status></small></div><div class="periods" role="group" aria-label="Return methodology"><button type="button" data-return-method="twr" aria-pressed="${returnMethod === 'twr'}">TWR</button><button type="button" data-return-method="mwr" aria-pressed="${returnMethod === 'mwr'}">MWR</button></div>`;
    const anchor = performanceSection.querySelector('.account-filter,.global-account-filter') || performanceSection.querySelector('.section-head');
    anchor?.after(selector);
    selector.querySelectorAll('button').forEach(button => button.onclick = () => {
      returnMethod = button.dataset.returnMethod;
      renderAnalyticsExperience(analyticsRange);
    });
  };

  renderAnalyticsExperience = range => {
    previousRender(range);
    const analytics = analyticsModel(range);
    const flows = analytics.dates.length ? performanceFlows(analytics.dates[0], analytics.dates.at(-1), analytics.accountScope) : [];
    const flowCount = flows.filter(flow => Number.isFinite(flow.amount)).length;
    const mwr = returnMethod === 'mwr' ? mwrModel(analytics, flows) : null;
    const performance = returnMethod === 'twr' ? analytics.performance : mwr.performance;
    const returns = returnMethod === 'twr' ? analytics.pr : mwr.returns;
    const monthlyReturns = returnMethod === 'twr' ? analytics.pr : mwr.monthlyReturns;
    const methodLabel = returnMethod.toUpperCase();
    addMethodSelector();
    const methodStatus = document.querySelector('#analytics [data-return-method-status]');
    if (methodStatus) {
      if (analytics.dates.length < 2) methodStatus.textContent = 'Return needs at least two dated NAV observations.';
      else if (flowCount < flows.length) methodStatus.textContent = 'A transfer in this period is missing a market value or exchange rate.';
      else methodStatus.textContent = returnMethod === 'mwr'
        ? `${flowCount} recognized external cash ${flowCount === 1 ? 'flow' : 'flows'} · XIRR`
        : 'External flows neutralized between valuation dates';
    }

    const sections = [...document.querySelectorAll('#analytics .report-section')];
    const find = title => sections.find(section => section.querySelector('h2')?.textContent === title);
    const top = find('Performance');
    const cards = top?.querySelector('.performance-cards:not(.relative-metrics)')?.querySelectorAll('.metric-card');
    const metrics = comparisonMetrics(performance, analytics.dates);
    const total = totalReturn(performance);
    [total, metrics[0], metrics[1], metrics[2], metrics[4]].forEach((value, index) => {
      const card = cards?.[index];
      if (!card) return;
      const strong = card.querySelector('strong');
      const context = card.querySelector('small');
      if (strong) {
        strong.textContent = value;
        strong.classList.toggle('negative', String(value).startsWith('-'));
        strong.classList.toggle('positive', !String(value).startsWith('-') && !['—', 'NaN'].includes(String(value)) && (index === 0 || index === 1));
      }
      if (context) context.textContent = `Portfolio · ${methodLabel} · selected period`;
    });
    const relativeMetrics = top?.querySelector('.relative-metrics');
    if (relativeMetrics) relativeMetrics.hidden = returnMethod === 'mwr';
    addAbsoluteValueCards(top, analytics, flows);

    const strategy = find('Strategy comparison')?.querySelector('.report-panel');
    if (strategy) strategy.innerHTML = table(['Strategy','Total return','Annualized return','Volatility','Sharpe','Sortino','Maximum drawdown','Wealth multiple'],[[`Portfolio · ${methodLabel}`,total,...metrics],['^GSPC',totalReturn(analytics.bv),...comparisonMetrics(analytics.bv,analytics.common)]]);

    const monthly = find('Monthly returns');
    const monthlyPanel = monthly?.querySelector('.exact-panel');
    if (monthlyPanel) monthlyPanel.innerHTML = exactMonthlyReturns({...analytics,pr:monthlyReturns});
    const monthlyNote = monthly?.querySelector('.panel-head p');
    if (monthlyNote) monthlyNote.textContent = returnMethod === 'twr' ? 'Time-weighted returns neutralize contributions, withdrawals, and transfers between portfolio accounts.' : 'Money-weighted returns use dated external cash flows and XIRR; matched internal account transfers are excluded.';

    const terminal = find('Portfolio chart');
    const frames = terminal?.querySelectorAll('.exact-terminal .plot-frame');
    if (frames?.length === 3) {
      const originalScale = portfolioScale;
      portfolioScale = 'indexed';
      const proxy = {...analytics,portfolio:performance};
      frames[0].innerHTML = technicalSvg('nav', proxy);
      frames[1].innerHTML = technicalSvg('macd', proxy);
      frames[2].innerHTML = technicalSvg('rsi', proxy);
      portfolioScale = originalScale;
      terminal.querySelector('.chart-controls label')?.setAttribute('hidden', '');
      const eyebrow = terminal.querySelector('.terminal-top .eyebrow');
      const value = terminal.querySelector('.terminal-top .nav-value');
      const note = terminal.querySelector('.terminal-top .terminal-note');
      if (eyebrow) eyebrow.textContent = `${methodLabel} performance index`;
      if (value) value.textContent = total;
      if (note) note.textContent = `Indexed to 100 at the selected period start · ${methodLabel}`;
      const chartTitle = terminal.querySelector('.indicator-head strong');
      if (chartTitle) chartTitle.textContent = `${methodLabel} index + Bollinger Bands`;
      const sectionDescription = terminal.querySelector(':scope > .section-head p');
      if (sectionDescription) sectionDescription.textContent = `${methodLabel} performance with Bollinger Bands and momentum indicators.`;
      terminal.querySelectorAll('.legend span').forEach(item => item.innerHTML = item.innerHTML.replace('Portfolio NAV', `${methodLabel} index`));
      alignTechnicalCharts(terminal, analytics.dates);
    }

    const worst = find('Worst drawdowns');
    if (worst) {
      worst.innerHTML = `<article class="panel exact-panel">${exactWorstDrawdowns({...analytics,performance})}</article>`;
      const description = worst.querySelector('.panel-head p');
      if (description) description.textContent = returnMethod === 'twr' ? 'Time-weighted drawdowns adjusted for external flows and account transfers.' : 'Money-weighted drawdowns based on the dated external-cash-flow XIRR index.';
    }

    syncOverviewPerformance(analytics, performance);
  };

  const style = document.createElement('style');
  style.textContent = '.return-method-selector{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:0 0 18px;padding:14px 16px;border:1px solid #dfe7eb;border-radius:9px;background:#fff}.return-method-selector>div:first-child{display:grid;grid-template-columns:auto auto;align-items:baseline;gap:2px 10px}.return-method-selector strong{font-size:13px}.return-method-selector small{grid-column:1/-1;color:#71828c;font-size:11px}.return-method-selector .periods{flex-wrap:nowrap}@media(max-width:600px){.return-method-selector{align-items:flex-start;flex-direction:column}.return-method-selector .periods{width:100%}.return-method-selector .periods button{flex:1}}';
  document.head.append(style);
})();
