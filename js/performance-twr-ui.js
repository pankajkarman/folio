(() => {
  const previousRender = renderAnalyticsExperience;

  renderAnalyticsExperience = range => {
    previousRender(range);
    const analytics = analyticsModel(range);
    const sections = [...document.querySelectorAll('#analytics .report-section')];
    const findSection = title => sections.find(section => section.querySelector('h2')?.textContent === title);
    const strategy = findSection('Strategy comparison');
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
  };

})();
