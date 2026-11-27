(() => {
  let selectedAccount = 'all';

  const accountKey = record => `${record.broker || 'Unknown'}|${String(record.fields?.accountLabel || record.fields?.statementSlot || 'Default')}`;
  const scopedRecords = () => selectedAccount === 'all'
    ? imported
    : imported.filter(record => accountKey(record) === selectedAccount);

  const navSeries = records => {
    const nav = {};
    reconstruct(records).nav.forEach(record => {
      if (record.currency !== 'EUR' || !(n(record.fields.total) > 0)) return;
      const date = day(record.date);
      nav[date] = (nav[date] || 0) + n(record.fields.total);
    });
    return selectedAccount === 'all' && prices.NAV ? prices.NAV : nav;
  };

  const renderContributionCurve = () => {
    const target = document.querySelector('#performance .muted');
    if (!target || typeof window.portfolioFlowTools?.analyze !== 'function') return;

    const records = scopedRecords();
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

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-dashboard-account]');
    if (button) selectedAccount = button.dataset.dashboardAccount || 'all';
  }, true);

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    renderContributionCurve();
  };

  renderContributionCurve();
})();
