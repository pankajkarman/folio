(() => {
  const periods = document.getElementById('overviewChartPeriods');
  const target = document.getElementById('overviewPerformanceChart');
  let range = 'all';
  periods.innerHTML = portfolioPeriodButtons('overview', range);

  const navSeries = records => {
    const nav = accountNavSeries(reconstruct(records), records);
    return portfolioAccount === 'all' && prices.NAV ? prices.NAV : nav;
  };

  const renderContributionCurve = () => {
    const records = portfolioRecords();
    const nav = navSeries(records);
    const history = Object.keys(nav).sort();
    const firstDate = performanceCutoff(history.at(-1), range);
    const dates = history.filter(date => date >= firstDate);
    if (!dates.length) {
      target.textContent = 'Import dated NAV to display portfolio performance.';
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

  periods.addEventListener('click', event => {
    const button = event.target.closest('[data-overview-range]');
    if (!button || button.dataset.overviewRange === range) return;
    range = button.dataset.overviewRange;
    periods.querySelectorAll('button').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    withPortfolioRender(renderContributionCurve);
  });
  renderContributionCurve();
})();
