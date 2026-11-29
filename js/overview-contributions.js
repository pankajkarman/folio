(() => {
  const periods = document.getElementById('overviewChartPeriods');
  const target = document.getElementById('overviewPerformanceChart');
  let range = 'all';

  const navSeries = records => {
    const nav = accountNavSeries(reconstruct(records), records);
    const importedNav = portfolioPrices().NAV;
    return portfolioAccount === 'all' && importedNav ? importedNav : nav;
  };

  const renderContributionCurve = () => {
    const records = portfolioRecords();
    const nav = navSeries(records);
    const history = Object.keys(nav).sort();
    const {start, end} = performanceDateBounds(history.at(-1), range);
    const dates = history.filter(date => date >= start && date <= end);
    if (!dates.length) {
      target.textContent = history.length ? 'No NAV observations in the selected period.'
        : 'Import dated NAV to display portfolio performance.';
      return;
    }

    const orderedFlows = window.portfolioFlowTools.analyze(records).externalFlows.slice()
      .sort((left, right) => left.date.localeCompare(right.date));
    let flowIndex = 0;
    let cumulative = 0;
    const contributions = dates.map(date => {
      while (flowIndex < orderedFlows.length && orderedFlows[flowIndex].date <= date) {
        cumulative += orderedFlows[flowIndex].amount;
        flowIndex += 1;
      }
      return cumulative;
    });

    target.innerHTML = plot(
      'Reported NAV and cumulative net contribution',
      [
        ['Portfolio NAV', dates.map(date => nav[date])],
        ['Cumulative net contribution', contributions]
      ],
      dates,
      euro
    );
  };

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    renderContributionCurve();
  };

  periods.append(createPeriodSelector('overviewCustomDates', 'Portfolio chart time period', 'periods', (selection, redraw = true) => {
    range = selection;
    if (redraw) withPortfolioRender(renderContributionCurve);
  }));
  renderContributionCurve();
})();
