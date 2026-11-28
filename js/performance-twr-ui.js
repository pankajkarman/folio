(() => {
  const previousRender = renderAnalyticsExperience;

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
            ['Portfolio', ...comparisonMetrics(series, analytics.dates, analytics.fundedPeriods)],
            ['^GSPC', ...comparisonMetrics(analytics.bv, analytics.common)]
          ]
        );
      }
    }
    const monthlyNote = monthly?.querySelector('.panel-head p');
    if (monthlyNote) {
      monthlyNote.textContent = 'Cash-flow-adjusted time-weighted returns. The latest month may be partial; contributions, withdrawals, and account transfers are neutralized.';
    }

  };

})();
