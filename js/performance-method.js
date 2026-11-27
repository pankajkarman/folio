(() => {
  let returnMethod = 'twr';
  const previousRender = renderAnalyticsExperience;

  const scopedRecords = () => {
    const active = document.querySelector('#analytics [data-dashboard-account][aria-pressed="true"], #analytics [data-performance-account][aria-pressed="true"]');
    const selected = active?.dataset.dashboardAccount || active?.dataset.performanceAccount || 'all';
    if (selected === 'all') return imported;
    return imported.filter(record => {
      const account = record.fields?.accountLabel || record.fields?.statementSlot || 'Default';
      return `${record.broker}|${account}` === selected;
    });
  };

  const externalFlows = () => {
    const records = scopedRecords();
    if (window.portfolioFlowTools) return window.portfolioFlowTools.analyze(records).externalFlows;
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

    return records.flatMap(record => {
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
    return denominator ? (values[endIndex] - values[startIndex] - netFlow) / denominator : NaN;
  };

  const mwrModel = analytics => {
    const flows = externalFlows();
    const dates = analytics.dates;
    const values = analytics.portfolio;
    const performance = values.map((_, index) => index ? 100 * (1 + modifiedDietz(dates, values, flows, 0, index)) : 100);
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
      monthlyReturns[last] = modifiedDietz(dates, values, flows, first, last + 1);
    });
    return {performance, returns, monthlyReturns};
  };

  const addMethodSelector = () => {
    const performanceSection = [...document.querySelectorAll('#analytics .report-section')]
      .find(section => section.querySelector('h2')?.textContent === 'Performance');
    if (!performanceSection) return;
    const selector = document.createElement('div');
    selector.className = 'return-method-selector';
    selector.innerHTML = `<div><span class="eyebrow">Return methodology</span><strong>${returnMethod === 'twr' ? 'Time-weighted return' : 'Money-weighted return'}</strong></div><div class="periods" role="group" aria-label="Return methodology"><button type="button" data-return-method="twr" aria-pressed="${returnMethod === 'twr'}">TWR</button><button type="button" data-return-method="mwr" aria-pressed="${returnMethod === 'mwr'}">MWR</button></div>`;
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
    const mwr = mwrModel(analytics);
    const performance = returnMethod === 'twr' ? analytics.performance : mwr.performance;
    const returns = returnMethod === 'twr' ? analytics.pr : mwr.returns;
    const monthlyReturns = returnMethod === 'twr' ? analytics.pr : mwr.monthlyReturns;
    const methodLabel = returnMethod.toUpperCase();
    addMethodSelector();

    const sections = [...document.querySelectorAll('#analytics .report-section')];
    const find = title => sections.find(section => section.querySelector('h2')?.textContent === title);
    const top = find('Performance');
    const cards = top?.querySelectorAll('.performance-cards:first-of-type .metric-card strong');
    const metrics = comparisonMetrics(performance, analytics.dates);
    const total = performance.length > 1 ? pct(performance.at(-1) / performance[0] - 1) : '—';
    [metrics[0], metrics[1], metrics[2], metrics[4], total].forEach((value, index) => {
      if (cards?.[index]) cards[index].textContent = value;
    });
    const relativeMetrics = top?.querySelector('.relative-metrics');
    if (relativeMetrics) relativeMetrics.hidden = returnMethod === 'mwr';

    const strategy = find('Strategy comparison')?.querySelector('.report-panel');
    if (strategy) strategy.innerHTML = table(['Strategy','CAGR','Volatility','Sharpe','Sortino','Maximum drawdown','Wealth multiple'],[[`Portfolio · ${methodLabel}`,...metrics],['^GSPC',...comparisonMetrics(analytics.bv,analytics.common)]]);

    const monthly = find('Monthly returns');
    const monthlyPanel = monthly?.querySelector('.exact-panel');
    if (monthlyPanel) monthlyPanel.innerHTML = exactMonthlyReturns({...analytics,pr:monthlyReturns});
    const monthlyNote = monthly?.querySelector('.panel-head p');
    if (monthlyNote) monthlyNote.textContent = returnMethod === 'twr' ? 'Time-weighted returns neutralize contributions, withdrawals, and transfers between portfolio accounts.' : 'Money-weighted returns use Modified Dietz with external cash flows; matched internal account transfers are excluded.';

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
      if (description) description.textContent = returnMethod === 'twr' ? 'Time-weighted drawdowns adjusted for external flows and account transfers.' : 'Money-weighted drawdowns based on external cash flows in the Modified Dietz performance index.';
    }
  };

  const style = document.createElement('style');
  style.textContent = '.return-method-selector{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:0 0 18px;padding:14px 16px;border:1px solid #dfe7eb;border-radius:9px;background:#fff}.return-method-selector>div:first-child{display:flex;align-items:baseline;gap:10px}.return-method-selector strong{font-size:13px}.return-method-selector .periods{flex-wrap:nowrap}@media(max-width:600px){.return-method-selector{align-items:flex-start;flex-direction:column}.return-method-selector .periods{width:100%}.return-method-selector .periods button{flex:1}}';
  document.head.append(style);
  renderAnalyticsExperience(analyticsRange);
})();
