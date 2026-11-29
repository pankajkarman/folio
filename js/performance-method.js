(() => {
  let returnMethod = 'mwr';
  const previousRender = renderAnalyticsExperience;

  const flowAnalysis = account => {
    const records = recordsForAccount(portfolioLedger(), account || 'all');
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
      const uploaded = portfolioPrices()[`FX:${currency}`] || {};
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

  const moneyWeightedReturn = (dates, values, flows, startIndex, endIndex) =>
    window.portfolioFlowTools.moneyWeighted(dates[startIndex], values[startIndex], dates[endIndex], values[endIndex], flows).cumulative;

  const mwrModel = (analytics, flows) => {
    const dates = analytics.dates;
    const values = analytics.portfolio;
    let start = 0;
    let funded = false;
    const performance = values.map((_, index) => {
      if (analytics.segmentStarts[index]) {
        start = index;
        funded = false;
      } else {
        funded = funded || !!analytics.fundedPeriods[index - 1];
      }
      if (!Number.isFinite(analytics.performance[index])) return NaN;
      return !funded ? 100 : 100 * (1 + moneyWeightedReturn(dates, values, flows, start, index));
    });
    const monthlyReturns = Array(Math.max(0, dates.length - 1)).fill(0);
    const monthIntervals = new Map();
    dates.slice(1).forEach((date, intervalIndex) => {
      const month = date.slice(0, 7);
      if (!monthIntervals.has(month)) monthIntervals.set(month, []);
      monthIntervals.get(month).push(intervalIndex);
    });
    monthIntervals.forEach(intervals => {
      const first = intervals[0];
      const last = intervals.at(-1);
      monthlyReturns[last] = intervals.some(index => analytics.segmentStarts[index + 1]) ||
        !intervals.some(index => analytics.fundedPeriods[index])
        ? NaN : moneyWeightedReturn(dates, values, flows, first, last + 1);
    });
    return {performance, monthlyReturns};
  };

  const totalReturn = (values, fundedPeriods) => {
    return values.length > 1 && values[0] > 0 && (!fundedPeriods || fundedPeriods.some(Boolean))
      ? pct(values.at(-1) / values[0] - 1) : '—';
  };

  const feeRate = (record, currency, rateAt) => {
    currency = String(currency || '').toUpperCase();
    if (currency === 'EUR') return 1;
    const date = day(record.date);
    const direct = n(record.fields?.fxRateToBase);
    const baseRate = rateAt(record.fields?.baseCurrency || 'EUR', date);
    return direct > 0 && baseRate > 0 && currency === String(record.currency || '').toUpperCase()
      ? direct * baseRate : rateAt(currency, date);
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

  const addAbsoluteValueCards = (top, analytics, flows, range, realized) => {
    if (!top) return;
    top.querySelector('.absolute-value-cards')?.remove();
    const dates = analytics.dates || [];
    const values = analytics.portfolio || [];
    const records = recordsForAccount(portfolioLedger(), analytics.accountScope || 'all');
    const lastRecord = records.reduce((latest, record) => {
      const date = day(record.date);
      return date > latest ? date : latest;
    }, '');
    const {start, end} = typeof range === 'string' && dates.length
      ? {start: dates[0], end: dates.at(-1)} : performanceDateBounds(lastRecord, range);
    const startValue = values[0];
    const endValue = values.at(-1);
    const hasOpening = Number.isFinite(startValue);
    const inPeriod = date => date >= start && date <= end;
    const capitalFlows = hasOpening ? flows : [
      ...analytics.flowAnalysis.externalFlows,
      ...analytics.flowAnalysis.unresolvedDates.map(date => ({date, amount: NaN}))
    ].filter(flow => inPeriod(flow.date));
    const netFlows = sum(capitalFlows.map(flow => flow.amount));
    const investment = hasOpening ? startValue + netFlows : capitalFlows.length ? netFlows : NaN;
    const navReturn = hasOpening && Number.isFinite(endValue) && dates.length > 1 ? endValue - startValue - netFlows : NaN;
    const useRealized = realized?.rows.length && (analytics.estimatedNav || dates.length < 2 || !hasOpening || !Number.isFinite(endValue));
    const absoluteReturn = useRealized ? realized.total : navReturn;
    const returnLabel = useRealized ? 'Realized total returns' : analytics.estimatedNav ? 'Estimated NAV return' : 'NAV total returns';
    const returnNote = useRealized ? 'Recorded sales and redemptions from MF, eToro and Revolut' : analytics.estimatedNav
      ? 'Based on available prices and transaction cash' : 'Includes income, cash, FX, taxes and costs';
    const rateAt = window.portfolioFlowTools.rateLookup(fullLedger(records));
    const feeSummary = records.reduce((summary, record) => {
      const date = day(record.date);
      if (!inPeriod(date)) return summary;
      const fee = feeValue(record);
      if (!(fee.amount > 0)) return summary;
      summary.entries += 1;
      const rate = feeRate(record, fee.currency, rateAt);
      if (rate > 0) summary.total += fee.amount * rate;
      else summary.unconverted += 1;
      return summary;
    }, {total: 0, entries: 0, unconverted: 0});
    const cards = document.createElement('div');
    cards.className = 'absolute-value-cards';
    cards.innerHTML = `
      <article class="absolute-value-card"><span>Total investment</span><strong>${euro(investment)}</strong><small>${hasOpening ? 'Starting NAV + net external capital' : 'Net external capital from transactions'}</small></article>
      <article class="absolute-value-card"><span>${returnLabel}</span><strong class="${absoluteReturn < 0 ? 'negative' : 'positive'}">${euro(absoluteReturn)}</strong><small>${returnNote}</small></article>
      <article class="absolute-value-card"><span>Total fees</span><strong>${euro(feeSummary.total)}</strong><small>${feeSummary.entries} fee/tax ${feeSummary.entries === 1 ? 'entry' : 'entries'}${feeSummary.unconverted ? ` · ${feeSummary.unconverted} missing FX` : ''}</small></article>`;
    const selector = top.querySelector('.return-method-selector');
    (selector || top.querySelector('.section-head'))?.after(cards);
  };

  const recordedRevolutReturn = (analytics, range) => {
    const records = recordsForAccount(portfolioLedger(), analytics.accountScope || 'all');
    const revolut = records.filter(record => record.broker === 'Revolut');
    const lastRecord = revolut.reduce((latest, record) => {
      const date = day(record.date);
      return date > latest ? date : latest;
    }, '');
    if (!lastRecord) return null;
    const {start, end} = performanceDateBounds(lastRecord, range);
    if (typeof range !== 'string' && (start === end || (!analytics.dates.length &&
      !revolut.some(record => day(record.date) >= start && day(record.date) <= end)))) return null;
    const rateAt = window.portfolioFlowTools.rateLookup(fullLedger(records));
    return {...revolutTradeReturn(revolut, portfolioPrices(), rateAt, start, end), end};
  };

  const realizedPerformance = (analytics, range) => {
    const records = recordsForAccount(portfolioLedger(), analytics.accountScope || 'all');
    if (!records.some(record => ['Revolut', 'eToro', mfCentralBroker].includes(record.broker))) return null;
    const lastRecord = records.reduce((latest, record) => {
      const date = day(record.date);
      return !record.fields?.periodBoundary && /^\d{4}-\d{2}-\d{2}$/.test(date) && date > latest ? date : latest;
    }, analytics.dates.at(-1) || '');
    const {start, end} = performanceDateBounds(lastRecord, range);
    const rows = window.portfolioFlowTools.monthlyRealizedPnl(records, reconstruct(records), start, end);
    return {rows, total: sum(rows.map(row => row.yearTotal))};
  };

  const renderRealizedPnl = (anchor, realized) => {
    if (!anchor || !realized) return;
    const {rows} = realized;
    const section = document.createElement('section');
    section.className = 'report-section';
    section.id = 'monthlyRealizedPnl';
    section.innerHTML = `<article class="card exact-panel">
      <header class="panel-head"><h3 class="monthly-euro-title">Monthly realized PnL (EUR)</h3>
      <p>Gains and losses on recorded sales and redemptions from MF, Revolut and EToro. Uses broker-reported results or matched purchase costs.</p></header>
      ${rows.length ? `${monthlyEuroHeatmap('Monthly realized PnL in euros', 'monthly-realized-pnl-table', rows)}
        <p class="unit-note">*Year totals cover the selected period. Months without recorded gains or losses and sales with missing cost or FX count as zero.</p>`
        : '<p class="unit-note">No dated records in the selected period.</p>'}
    </article>`;
    anchor.after(section);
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

  renderAnalyticsExperience = (range = analyticsRange) => {
    previousRender(range);
    const analytics = analyticsModel(range);
    const flows = analytics.dates.length ? performanceFlows(analytics.dates[0], analytics.dates.at(-1), analytics.accountScope) : [];
    const flowCount = flows.filter(flow => Number.isFinite(flow.amount)).length;
    const mwr = returnMethod === 'mwr' ? mwrModel(analytics, flows) : null;
    const performance = returnMethod === 'twr' ? analytics.performance : mwr.performance;
    const restart = analytics.segmentStarts.lastIndexOf(true);
    const measured = window.portfolioFlowTools.lastMeasuredSpan(performance, analytics.segmentStarts, analytics.fundedPeriods);
    const start = measured?.start ?? Math.max(0, restart);
    const end = measured?.end ?? performance.length - 1;
    const narrowed = !!measured && (start > 0 || end < performance.length - 1);
    const linkedPerformance = performance.slice(start, end + 1);
    const fundedPeriods = analytics.fundedPeriods.slice(start, end);
    const prior = restart > 0 && start >= restart
      ? window.portfolioFlowTools.lastMeasuredSpan(performance, analytics.segmentStarts, analytics.fundedPeriods, restart - 1) : null;
    const measuredDates = narrowed ? `${reportDate(analytics.dates[start])} to ${reportDate(analytics.dates[end])}` : '';
    const total = totalReturn(linkedPerformance, fundedPeriods);
    const tradeReturn = total === '—' ? recordedRevolutReturn(analytics, range) : null;
    const useTradeReturn = total === '—' && Number.isFinite(tradeReturn?.ratio);
    const realized = realizedPerformance(analytics, range);
    const shownTotal = useTradeReturn ? pct(tradeReturn.ratio) : total;
    const monthlyReturns = returnMethod === 'twr' ? analytics.pr : mwr.monthlyReturns;
    const methodLabel = returnMethod.toUpperCase();
    addMethodSelector();
    const methodStatus = document.querySelector('#analytics [data-return-method-status]');
    if (methodStatus) {
      if (analytics.dates.length < 2) methodStatus.textContent = 'Return needs at least two dated NAV observations.';
      else if (narrowed) methodStatus.textContent = `Measured return from ${measuredDates}.${prior ? ` Before the restart, the last measured return was ${pct(prior.cumulative)}.` : ''}`;
      else if (flowCount < flows.length) methodStatus.textContent = 'A transfer in this period is missing a market value or exchange rate.';
      else if (!measured) methodStatus.textContent = 'No funded return intervals in the displayed span.';
      else methodStatus.textContent = returnMethod === 'mwr'
        ? `${flowCount} recognized external cash ${flowCount === 1 ? 'flow' : 'flows'} · XIRR`
        : 'External flows neutralized between valuation dates';
      if (analytics.estimatedNav) methodStatus.textContent += ' Estimated NAV carries forward the last available marks and assumes zero opening cash. Volatility and risk ratios require dated NAV history.';
      if (useTradeReturn) {
        methodStatus.textContent += ` The Revolut trade return through ${reportDate(tradeReturn.end)} uses available prices. Trade return divides PnL by opening holdings value plus purchases.${tradeReturn.partial ? ' Positions with missing data are excluded.' : ''}`;
      }
    }

    const sections = [...document.querySelectorAll('#analytics .report-section')];
    const find = title => sections.find(section => section.querySelector('h2')?.textContent === title);
    const top = find('Performance');
    const cards = top?.querySelector('.performance-cards:not(.relative-metrics)')?.querySelectorAll('.metric-card');
    const metrics = comparisonMetrics(linkedPerformance, analytics.dates.slice(start, end + 1), fundedPeriods);
    if (analytics.estimatedNav) metrics.fill('—', 1, 4);
    if (mwr && measured) {
      const {dates, portfolio} = analytics;
      metrics[0] = pct(window.portfolioFlowTools.moneyWeighted(dates[start], portfolio[start], dates[end], portfolio[end], flows).annualized);
    }
    // Drawdown measures the investment path. A fresh contribution or
    // withdrawal can change the cumulative XIRR even with flat prices.
    const twrDrawdown = maxPortfolioDrawdown(analytics);
    metrics[4] = twrDrawdown;
    [shownTotal, metrics[0], metrics[1], metrics[2], metrics[4]].forEach((value, index) => {
      const card = cards?.[index];
      if (!card) return;
      const strong = card.querySelector('strong');
      const context = card.querySelector('small');
      if (strong) {
        strong.textContent = value;
        if (index === 3 && value === '—') strong.title = analytics.estimatedNav ? 'Sharpe requires dated NAV history.' : 'Sharpe requires at least two funded return intervals and measurable volatility.';
        strong.classList.toggle('negative', String(value).startsWith('-'));
        strong.classList.toggle('positive', !String(value).startsWith('-') && !['—', 'NaN'].includes(String(value)) && (index === 0 || index === 1));
      }
      const method = index >= 2 ? 'TWR' : methodLabel;
      if (index === 0 && useTradeReturn) {
        card.querySelector('span').textContent = 'Revolut trade return';
        if (context) context.textContent = 'PnL on recorded investments';
        return;
      }
      if (context) {
        const scope = analytics.estimatedNav ? 'Estimated' : 'Portfolio';
        context.textContent = `${scope} · ${method} · ${index !== 4 && narrowed ? measuredDates : 'selected period'}`;
      }
    });
    const relativeMetrics = top?.querySelector('.relative-metrics');
    if (relativeMetrics) relativeMetrics.hidden = returnMethod === 'mwr' || analytics.estimatedNav;
    addAbsoluteValueCards(top, analytics, flows, range, realized);

    const strategy = find('Strategy comparison')?.querySelector('.report-panel');
    if (strategy) strategy.innerHTML = table(['Strategy','Total return','Annualized return','Volatility (TWR)','Sharpe (TWR)','Sortino (TWR)','Maximum drawdown (TWR)','Wealth multiple'],[[`Portfolio · ${methodLabel}`,total,...metrics],['^GSPC',totalReturn(analytics.bv),...comparisonMetrics(analytics.bv,analytics.common)]]);

    const monthly = find('Monthly returns');
    const monthlyPanel = monthly?.querySelector('.exact-panel');
    const monthlyMethod = returnMethod === 'twr'
      ? 'Percentages use time-weighted returns.'
      : 'Percentages use money-weighted returns.';
    if (monthlyPanel) monthlyPanel.innerHTML = exactMonthlyReturns({...analytics, pr: monthlyReturns}, monthlyMethod);
    renderRealizedPnl(monthly || top, realized);

    const terminal = find('Portfolio chart');
    const frames = terminal?.querySelectorAll('.exact-terminal .plot-frame');
    if (frames?.length === 3) {
      ['nav', 'macd', 'rsi'].forEach((kind, index) => {
        frames[index].innerHTML = technicalSvg(kind, performance, analytics.dates, analytics.segmentStarts);
      });
      const eyebrow = terminal.querySelector('.terminal-top .eyebrow');
      const value = terminal.querySelector('.terminal-top .nav-value');
      const note = terminal.querySelector('.terminal-top .terminal-note');
      if (eyebrow) eyebrow.textContent = `${methodLabel} performance index`;
      if (value) value.textContent = total;
      if (note) note.textContent = restart > 0
        ? `The index restarts at 100 where returns cannot be linked. Latest restart ${reportDate(analytics.dates[restart])}.`
        : `Indexed to 100 at the selected period start · ${methodLabel}`;
      const chartTitle = terminal.querySelector('.indicator-head strong');
      if (chartTitle) chartTitle.textContent = `${methodLabel} index + Bollinger Bands`;
      const sectionDescription = terminal.querySelector(':scope > .section-head p');
      if (sectionDescription) sectionDescription.textContent = `${analytics.estimatedNav ? 'Estimated ' : ''}${methodLabel} performance with Bollinger Bands and momentum indicators.`;
      alignTechnicalCharts(terminal, analytics.dates);
    }

    const worst = find('Worst drawdowns')?.querySelector('.report-panel');
    if (worst) {
      worst.classList.add('exact-panel');
      worst.innerHTML = exactWorstDrawdowns(analytics);
    }

  };

  const style = document.createElement('style');
  style.textContent = '.return-method-selector{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:0 0 18px;padding:14px 16px;border:1px solid #dfe7eb;border-radius:9px;background:#fff}.return-method-selector>div:first-child{display:grid;grid-template-columns:auto auto;align-items:baseline;gap:2px 10px}.return-method-selector strong{font-size:13px}.return-method-selector small{grid-column:1/-1;color:#71828c;font-size:11px}.return-method-selector .periods{flex-wrap:nowrap}@media(max-width:600px){.return-method-selector{align-items:flex-start;flex-direction:column}.return-method-selector .periods{width:100%}.return-method-selector .periods button{flex:1}}';
  document.head.append(style);
})();
