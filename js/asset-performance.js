(() => {
  const navigation = document.getElementById('pageNav');
  const folioPerformanceNav = navigation?.querySelector('button[data-page="Analytics"]');
  const holdingsSection = document.getElementById('holdings');
  if (!navigation || !folioPerformanceNav || !holdingsSection) return;

  folioPerformanceNav.innerHTML = '▥ &nbsp; Folio Performance';

  const assetPerformanceNav = document.createElement('button');
  assetPerformanceNav.type = 'button';
  assetPerformanceNav.dataset.page = 'Asset Performance';
  assetPerformanceNav.innerHTML = '▤ &nbsp; Asset Performance';
  folioPerformanceNav.after(assetPerformanceNav);

  const section = document.createElement('section');
  section.id = 'assetPerformance';
  section.hidden = true;
  holdingsSection.after(section);

  let selectedView = 'detailed';
  let returnMode = 'absolute';
  let positionScope = 'all';
  const detailSort = {key: 'return', direction: 'desc'};


  const formatPercent = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%` : '—';
  const formatPnl = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${euro(value)}` : '—';

  const openAssetRows = positions => {
    const rates = valuationRates(portfolioLedger());
    const grouped = new Map();
    for (const position of positions) {
      const {base, baseCost, basePnl} = valuePosition(position, rates);
      const key = position.symbol.toUpperCase();
      const item = grouped.get(key) || {asset: position.symbol, accounts: new Set(), value: 0, cost: 0, pnl: 0};
      item.accounts.add(portfolioAccountKey(position.broker, position.account));
      item.value += base;
      item.cost += baseCost;
      item.pnl += basePnl;
      grouped.set(key, item);
    }
    return [...grouped.values()].map(item => ({...item, status: 'open', accounts: item.accounts.size,
      percent: item.cost ? item.pnl / Math.abs(item.cost) : NaN}));
  };

  const closedAssetRows = (openRows, saleBasis, saleBasisInBase) => {
    const openAssets = new Set(openRows.map(row => row.asset.toUpperCase()));
    const grouped = new Map();
    const records = portfolioRecords();
    const rateAt = window.portfolioFlowTools.rateLookup(fullLedger(records));
    records.forEach(record => {
      const fields = record.fields || {};
      const type = `${record.type || ''} ${fields.buySell || ''} ${fields.type || ''}`.toLowerCase();
      const buy = /(^|\b)buy(\b|$)/.test(type);
      const sell = /(^|\b)sell(\b|$)|liquidat|redemption|matur|expired|delisted|merger.*cash/.test(type);
      const asset = String(record.symbol || '').trim();
      if ((!buy && !sell) || !asset) return;
      const assetKey = asset.toUpperCase();
      const parsedQuantity = n(record.quantity || record.fields?.quantity);
      const quantity = Number.isFinite(parsedQuantity) ? Math.abs(parsedQuantity) : 0;
      if (!grouped.has(assetKey)) grouped.set(assetKey, {asset, accounts: new Set(), units: 0, cost: 0, pnl: 0,
        buys: 0, closes: 0, valuedTrades: 0, valuedCloses: 0, closedCost: 0, closedPnl: 0});
      const item = grouped.get(assetKey);
      item.accounts.add(ledgerAccountKey(record));
      item.units += (buy ? 1 : -1) * quantity;
      if (buy) item.buys += 1;
      const closes = sell || /^C(?:$|[;,])/i.test(fields.openCloseIndicator || '');
      if (closes) item.closes += 1;
      const direct = n(fields.fxRateToBase);
      const baseRate = rateAt(fields.baseCurrency || 'EUR', day(record.date));
      const rate = record.currency === 'EUR' ? 1 : direct > 0 && baseRate > 0 ? direct * baseRate : rateAt(record.currency, day(record.date));
      const reportedEurPnl = n(fields.fifoPnlRealizedInBase);
      if (!(rate > 0) && !Number.isFinite(reportedEurPnl)) return;
      let cash = n(fields.netCash || record.amount || fields.proceeds);
      if (!Number.isFinite(cash)) {
        const price = n(fields.tradePrice);
        const multiplier = n(fields.multiplier) > 0 ? n(fields.multiplier) : 1;
        const fee = !fields.ibCommissionCurrency || fields.ibCommissionCurrency === record.currency ? Math.abs(n(record.fee)) || 0 : 0;
        if (quantity > 0 && price >= 0) cash = quantity * price * multiplier + (buy ? fee : -fee);
      }
      if (Number.isFinite(cash) && rate > 0) {
        cash = Math.abs(cash);
        item.valuedTrades += 1;
        item.pnl += (buy ? -1 : 1) * cash * rate;
        if (buy) item.cost += cash * rate;
      }
      if (closes) {
        const brokerPnl = n(fields.fifoPnlRealized);
        const basis = n(fields.costBasis || fields.costBasisMoney);
        let cost = Number.isFinite(basis) ? Math.abs(basis) : saleBasis.get(record);
        if (!Number.isFinite(cost) && Number.isFinite(brokerPnl)) cost = cash + (buy ? brokerPnl : -brokerPnl);
        const pnl = Number.isFinite(brokerPnl) ? brokerPnl : (cash - cost) * (buy ? -1 : 1);
        const baseCost = record.broker === 'Revolut' ? saleBasisInBase.get(record) : cost * rate;
        const basePnl = Number.isFinite(reportedEurPnl) ? reportedEurPnl
          : record.broker === 'Revolut' ? cash * rate - baseCost : pnl * rate;
        if (!Number.isFinite(basePnl)) return;
        item.valuedCloses += 1;
        item.closedCost += baseCost >= 0 ? baseCost : NaN;
        item.closedPnl += basePnl;
      }
    });
    return [...grouped.values()].filter(item => !openAssets.has(item.asset.toUpperCase()) && item.closes > 0).map(item => {
      const allClosesValued = item.valuedCloses === item.closes;
      const completeRoundTrip = item.buys > 0 && Math.abs(item.units) < 1e-8 && item.valuedTrades === item.buys + item.closes;
      const cost = allClosesValued ? item.closedCost : completeRoundTrip ? item.cost : NaN;
      const pnl = allClosesValued ? item.closedPnl : completeRoundTrip ? item.pnl : NaN;
      return {
        asset: item.asset,
        status: 'closed',
        accounts: item.accounts.size,
        cost,
        value: 0,
        pnl,
        percent: cost && Number.isFinite(pnl) ? pnl / cost : NaN
      };
    });
  };

  const assetRows = () => {
    const {positions, saleBasis, saleBasisInBase} = reconstruct(portfolioRecords());
    const open = openAssetRows(positions);
    const closed = closedAssetRows(open, saleBasis, saleBasisInBase);
    return [...open, ...closed];
  };

  const detailedReport = rows => {
    const wrapper = document.createElement('div');
    wrapper.className = 'card asset-performance-detail';
    wrapper.dataset.assetPerformanceView = 'detailed';
    const returnHeading = returnMode === 'absolute' ? 'P&L (EUR)' : 'P&L %';
    const returnValue = row => returnMode === 'absolute' ? formatPnl(row.pnl) : formatPercent(row.percent);
    const columns = [
      {key: 'asset', label: 'Asset', value: row => row.asset, text: true},
      {key: 'status', label: 'Position', value: row => row.status, text: true},
      {key: 'accounts', label: 'Accounts', value: row => row.accounts},
      {key: 'cost', label: 'Cost (EUR)', value: row => row.cost},
      {key: 'value', label: 'Value (EUR)', value: row => row.value},
      {key: 'return', label: returnHeading, value: row => returnMode === 'absolute' ? row.pnl : row.percent}
    ];
    const sortedRows = sortTableRows(rows, columns, detailSort, (left, right) => tableTextOrder.compare(left.asset, right.asset));
    wrapper.innerHTML = `<div class="asset-report-head"><div><h2>Asset P&amp;L report</h2><p>Select any column heading to sort the report.</p></div><span>${rows.length} assets</span></div>${table(columns.map(column => column.label), sortedRows.map(row => [row.asset, row.status === 'open' ? 'Open' : 'Closed', row.accounts, euro(row.cost), euro(row.value), returnValue(row)]))}`;
    bindTableSorting(wrapper.querySelector('table'), columns, detailSort, renderAssetPerformance);
    wrapper.querySelectorAll('tbody tr').forEach((row, index) => {
      if (Number.isFinite(sortedRows[index].pnl)) row.classList.add(sortedRows[index].pnl < 0 ? 'asset-loss-row' : 'asset-gain-row');
    });
    return wrapper;
  };

  const heatmap = rows => {
    const wrapper = document.createElement('div');
    wrapper.className = 'asset-performance-heatmap';
    wrapper.dataset.assetPerformanceView = 'heatmap';
    if (!rows.length) {
      wrapper.innerHTML = '<div class="card"><p>No assets match the selected position filter.</p></div>';
      return wrapper;
    }
    const metric = row => returnMode === 'absolute' ? row.pnl : row.percent;
    const maximum = Math.max(...rows.map(row => Math.abs(metric(row))).filter(Number.isFinite), .0001);
    rows.forEach(row => {
      const tile = document.createElement('article');
      const metricValue = metric(row);
      const intensity = Number.isFinite(metricValue) ? Math.min(.92, .16 + Math.abs(metricValue) / maximum * .76) : .16;
      tile.className = `asset-heatmap-tile ${!Number.isFinite(row.pnl) ? 'neutral' : row.pnl < 0 ? 'loss' : 'gain'}`;
      tile.style.setProperty('--asset-heat', intensity);
      tile.innerHTML = `<div><strong>${esc(row.asset)}</strong><span class="asset-position-state ${row.status}">${row.status === 'open' ? 'Open' : 'Closed'}</span></div><div><b>${returnMode === 'absolute' ? formatPnl(row.pnl) : formatPercent(row.percent)}</b><span>${row.accounts} ${row.accounts === 1 ? 'account' : 'accounts'}</span></div>`;
      wrapper.append(tile);
    });
    return wrapper;
  };

  const applyView = () => {
    section.querySelectorAll('[data-asset-performance-view]').forEach(view => {
      view.hidden = view.dataset.assetPerformanceView !== selectedView;
    });
    section.querySelectorAll('[data-asset-view-button]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.assetViewButton === selectedView));
    });
    section.querySelectorAll('[data-asset-return-button]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.assetReturnButton === returnMode));
    });
    section.querySelectorAll('[data-asset-position-button]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.assetPositionButton === positionScope));
    });
  };

  const renderAssetPerformance = () => {
    const allRows = assetRows();
    const rows = allRows
      .filter(row => positionScope === 'all' || row.status === positionScope)
      .sort((a, b) => {
        const aValue = returnMode === 'absolute' ? a.pnl : a.percent;
        const bValue = returnMode === 'absolute' ? b.pnl : b.percent;
        return (Number.isFinite(bValue) ? bValue : -Infinity) - (Number.isFinite(aValue) ? aValue : -Infinity);
      });
    const valuedRows = rows.filter(row => Number.isFinite(row.pnl));
    const totalPnl = valuedRows.length === rows.length ? sum(rows.map(row => row.pnl)) : NaN;
    const totalCost = sum(rows.map(row => row.cost));
    const aggregatePercent = totalCost ? totalPnl / totalCost : NaN;
    const gains = valuedRows.filter(row => row.pnl >= 0).length;
    section.replaceChildren();
    const hero = document.createElement('div');
    hero.className = 'asset-performance-hero';
    const aggregate = returnMode === 'absolute' ? formatPnl(totalPnl) : formatPercent(aggregatePercent);
    hero.innerHTML = `<div><span class="eyebrow">Holdings attribution</span><h2>Asset performance</h2><p>Open unrealized and closed trade-attributed P&amp;L from imported portfolio records.</p></div><div class="asset-performance-total"><span>${returnMode === 'absolute' ? 'Attributed asset P&L' : 'Aggregate asset return'}</span><strong class="${totalPnl < 0 ? 'negative' : 'positive'}">${aggregate}</strong><small>${gains} gaining · ${valuedRows.length - gains} losing${valuedRows.length < rows.length ? ` · ${rows.length - valuedRows.length} unvalued` : ''}</small></div>`;
    const controls = document.createElement('div');
    controls.className = 'asset-view-controls';
    controls.innerHTML = '<div class="asset-control-group"><span>Report view</span><div class="asset-view-buttons" role="group" aria-label="Asset performance report view"><button type="button" data-asset-view-button="heatmap">Heatmap</button><button type="button" data-asset-view-button="detailed">Detailed report</button></div></div><div class="asset-control-group"><span>Returns</span><div class="asset-view-buttons" role="group" aria-label="Return display"><button type="button" data-asset-return-button="absolute">Absolute</button><button type="button" data-asset-return-button="percentage">Percentage</button></div></div><div class="asset-control-group"><span>Positions</span><div class="asset-view-buttons" role="group" aria-label="Position status"><button type="button" data-asset-position-button="all">All</button><button type="button" data-asset-position-button="open">Open</button><button type="button" data-asset-position-button="closed">Closed</button></div></div>';
    const reconciliation = document.createElement('p');
    reconciliation.className = 'asset-return-note';
    reconciliation.textContent = 'Asset P&L is security-attributed. Folio total return is NAV-based and also includes dividends, interest, cash and FX changes, taxes, and costs that are not assigned to an asset; the totals can therefore differ.';
    const detailed = detailedReport(rows);
    section.append(hero, controls, reconciliation, heatmap(rows), detailed);
    controls.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      if (button.dataset.assetViewButton) {
        selectedView = button.dataset.assetViewButton;
        applyView();
        return;
      }
      if (button.dataset.assetReturnButton) {
        returnMode = button.dataset.assetReturnButton;
        if (detailSort.key === 'return') detailSort.direction = 'desc';
      }
      if (button.dataset.assetPositionButton) positionScope = button.dataset.assetPositionButton;
      renderAssetPerformance();
    }));
    applyView();
    return detailed.querySelector('table');
  };

  const openAssetPerformance = () => {
    document.querySelector('nav .active')?.classList.remove('active');
    assetPerformanceNav.classList.add('active');
    document.getElementById('title').textContent = 'Asset Performance';
    document.getElementById('metrics').style.display = 'none';
    document.getElementById('charts').style.display = 'none';
    ['holdings', 'transactions', 'analytics', 'homeAnalytics', 'brokerImports', 'dividends', 'warnings'].forEach(id => {
      const element = document.getElementById(id);
      if (element) element.hidden = true;
    });
    withPortfolioRender(renderAssetPerformance);
    section.hidden = false;
    window.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  };

  assetPerformanceNav.addEventListener('click', openAssetPerformance);
  folioPerformanceNav.addEventListener('click', () => queueMicrotask(() => {
    document.getElementById('title').textContent = 'Folio Performance';
  }));
  navigation.querySelectorAll('button:not([data-page="Asset Performance"])').forEach(button => {
    button.addEventListener('click', () => { section.hidden = true; });
  });

  const previousRefresh = refresh;
  document.addEventListener('portfoliosourcechange', () => { positionScope = 'all'; });
  document.addEventListener('portfolioaccountchange', () => {
    if (!section.hidden) renderAssetPerformance();
  });
  refresh = () => {
    previousRefresh();
    if (!section.hidden) renderAssetPerformance();
  };
})();
