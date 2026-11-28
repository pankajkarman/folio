(() => {
  const navSeries = records => {
    const nav = accountNavSeries(reconstruct(records), records);
    return portfolioAccount === 'all' && prices.NAV ? prices.NAV : nav;
  };

  const renderContributionCurve = () => {
    const target = document.querySelector('#performance .muted');
    if (!target || typeof window.portfolioFlowTools?.analyze !== 'function') return;

    const records = portfolioRecords();
    const nav = navSeries(records);
    const dates = Object.keys(nav).sort();
    if (!dates.length) return;

    const dailyFlows = new Map();
    window.portfolioFlowTools.analyze(records).externalFlows.forEach(flow => {
      dailyFlows.set(flow.date, (dailyFlows.get(flow.date) || 0) + flow.amount);
    });
    const orderedFlows = [...dailyFlows].sort(([left], [right]) => left.localeCompare(right));
    let flowIndex = 0;
    let cumulative = 0;
    const contributions = dates.map(date => {
      while (flowIndex < orderedFlows.length && orderedFlows[flowIndex][0] <= date) {
        cumulative += orderedFlows[flowIndex][1];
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

  renderContributionCurve();
})();
