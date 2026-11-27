(() => {
  const previousRender = renderAnalyticsExperience;

  const totalReturn = values => {
    const finite = values.filter(Number.isFinite);
    return finite.length > 1 && finite[0] !== 0 ? pct(finite.at(-1) / finite[0] - 1) : '—';
  };

  const syncOverviewPerformance = () => {
    const panel = document.querySelector('#performance .overview-risk-panel');
    if (!panel) return;

    const analytics = analyticsModel('all');
    const portfolio = analytics.performance || analytics.portfolio;
    const portfolioMetrics = comparisonMetrics(portfolio, analytics.dates);
    const benchmarkMetrics = comparisonMetrics(analytics.bv, analytics.common);
    const labels = ['CAGR', 'Annualized volatility', 'Sharpe ratio', 'Sortino ratio', 'Maximum drawdown', 'Wealth multiple'];
    const rows = labels.map((label, index) => [label, portfolioMetrics[index], benchmarkMetrics[index]]);
    rows.splice(1, 0, ['Total return', totalReturn(portfolio), totalReturn(analytics.bv)]);

    panel.innerHTML = `
      <div class="overview-risk-head">
        <div><span class="eyebrow">Risk summary</span><h2>Performance &amp; risk</h2></div>
        <span class="badge">Cash-flow-adjusted TWR</span>
      </div>
      ${table(['Metric', 'Portfolio', '^GSPC'], rows)}`;
  };

  renderAnalyticsExperience = range => {
    previousRender(range);
    const analytics = analyticsModel(range);
    const sections = [...document.querySelectorAll('#analytics .report-section')];
    const findSection = title => sections.find(section => section.querySelector('h2')?.textContent === title);
    const strategy = findSection('Strategy comparison');
    const monthly = findSection('Monthly returns');
    const series = analytics.performance || analytics.portfolio;

    if (strategy) {
      const panel = strategy.querySelector('.report-panel');
      if (panel) {
        panel.innerHTML = table(
          ['Strategy', 'CAGR', 'Volatility', 'Sharpe', 'Sortino', 'Daily max drawdown', 'Wealth multiple'],
          [
            ['Portfolio', ...comparisonMetrics(series, analytics.dates)],
            ['^GSPC', ...comparisonMetrics(analytics.bv, analytics.common)]
          ]
        );
      }
    }

    const monthlyNote = monthly?.querySelector('.panel-head p');
    if (monthlyNote) {
      monthlyNote.textContent = 'Cash-flow-adjusted time-weighted returns. The latest month may be partial; contributions, withdrawals, and account transfers are neutralized.';
    }

    syncOverviewPerformance();
  };

  renderAnalyticsExperience(analyticsRange);
  syncOverviewPerformance();

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    // Some import refresh paths rebuild the legacy analytics markup. Always finish
    // with the current report renderer and the same TWR summary used above.
    renderAnalyticsExperience(analyticsRange);
    syncOverviewPerformance();
  };
})();
