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
  let selectedAccount = 'all';
  let detailSortKey = 'return';
  let detailSortDirection = 'desc';

  const recordAccountKey = record => `${record.broker || 'Unknown'}|${record.fields?.accountLabel || record.fields?.statementSlot || 'Default'}`;
  const accountName = key => {
    const [broker, value] = key.split('|');
    const match = imported.find(record => recordAccountKey(record) === key);
    const label = match?.fields?.accountLabel || (value === 'Default' ? 'Default' : `Account ${value}`);
    return {broker, label};
  };

  const parseMoney = value => {
    const parsed = Number(String(value || '').replace(/[^0-9,.-]/g, '').replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : NaN;
  };

  const formatPercent = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%` : '—';
  const formatPnl = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${euro(value)}` : '—';

  const openAssetRows = () => {
    const body = document.getElementById('rows');
    if (!body) return [];
    const summaries = [...body.querySelectorAll('tr.holding-summary')];
    if (summaries.length) {
      if (selectedAccount !== 'all') {
        const selected = accountName(selectedAccount);
        const accountText = `${selected.broker} · ${selected.label}`;
        const summaryById = new Map(summaries.map(row => [row.dataset.holding, row]));
        return [...body.querySelectorAll('tr.holding-detail')].filter(row => {
          const label = row.cells[0]?.textContent.replace('↳', '').trim();
          return label === accountText;
        }).map(row => {
          const summary = summaryById.get(row.dataset.parent);
          const cost = parseMoney(row.cells[4]?.textContent);
          const value = parseMoney(row.cells[5]?.textContent);
          const pnl = Number.isFinite(cost) && Number.isFinite(value) ? value - cost : NaN;
          return {
            asset: summary?.querySelector('strong')?.textContent.trim() || 'Unknown',
            status: 'open',
            accounts: 1,
            cost,
            value,
            pnl,
            percent: cost ? pnl / Math.abs(cost) : NaN
          };
        }).filter(row => Number.isFinite(row.pnl)).sort((a, b) => b.pnl - a.pnl);
      }
      return summaries.map(row => {
        const cells = [...row.cells];
        const cost = parseMoney(cells[4]?.textContent);
        const value = parseMoney(cells[5]?.textContent);
        const pnl = Number.isFinite(cost) && Number.isFinite(value) ? value - cost : NaN;
        return {
          asset: cells[0]?.querySelector('strong')?.textContent.trim() || cells[0]?.textContent.trim() || 'Unknown',
          status: 'open',
          accounts: Number.parseInt(cells[1]?.textContent, 10) || 1,
          cost,
          value,
          pnl,
          percent: cost ? pnl / Math.abs(cost) : NaN
        };
      }).filter(row => Number.isFinite(row.pnl)).sort((a, b) => b.pnl - a.pnl);
    }

    const grouped = new Map();
    [...body.rows].forEach(row => {
      const cells = [...row.cells];
      if (cells.length < 6 || cells[0]?.textContent.trim() === 'No open positions found.') return;
      const asset = cells[0]?.textContent.trim();
      const cost = parseMoney(cells[4]?.textContent);
      const value = parseMoney(cells[5]?.textContent);
      if (!asset || !Number.isFinite(cost) || !Number.isFinite(value)) return;
      if (!grouped.has(asset)) grouped.set(asset, {asset, accounts: new Set(), cost: 0, value: 0});
      const item = grouped.get(asset);
      item.accounts.add(cells[1]?.textContent.trim() || 'Account');
      item.cost += cost;
      item.value += value;
    });
    return [...grouped.values()].map(item => {
      const pnl = item.value - item.cost;
      return {...item, status: 'open', accounts: item.accounts.size, pnl, percent: item.cost ? pnl / Math.abs(item.cost) : NaN};
    }).sort((a, b) => b.pnl - a.pnl);
  };

  const normalizedDate = value => {
    const match = String(value || '').match(/^(\d{4})-?(\d{2})-?(\d{2})/);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
  };

  const valueAtOrBefore = (entries, date) => {
    let low = 0;
    let high = entries.length - 1;
    let match = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (entries[middle][0] <= date) { match = middle; low = middle + 1; }
      else high = middle - 1;
    }
    return match >= 0 ? entries[match][1] : NaN;
  };

  const createFxResolver = records => {
    const history = new Map();
    records.forEach(record => {
      const currency = String(record.currency || record.fields?.fromCurrency || '').toUpperCase();
      let rate = n(record.fields?.fxRateToBase);
      if (record.type === 'ConversionRate' && record.fields?.toCurrency === 'EUR') rate = n(record.fields?.rate);
      const date = normalizedDate(record.date);
      if (!currency || !date || !(rate > 0)) return;
      if (!history.has(currency)) history.set(currency, []);
      history.get(currency).push([date, rate]);
    });
    history.forEach(entries => entries.sort((left, right) => left[0].localeCompare(right[0])));
    const uploaded = new Map();
    return record => {
      const currency = String(record.currency || '').toUpperCase();
      if (currency === 'EUR') return 1;
      const direct = n(record.fields?.fxRateToBase);
      if (direct > 0) return direct;
      const date = normalizedDate(record.date);
      if (!uploaded.has(currency)) {
        uploaded.set(currency, Object.entries(prices[`FX:${currency}`] || {}).sort((left, right) => left[0].localeCompare(right[0])));
      }
      const uploadedRate = n(valueAtOrBefore(uploaded.get(currency), date));
      if (uploadedRate > 0) return uploadedRate;
      return n(valueAtOrBefore(history.get(currency) || [], date));
    };
  };

  const closedAssetRows = openRows => {
    const openAssets = new Set(openRows.map(row => row.asset.toUpperCase()));
    const grouped = new Map();
    const records = imported.filter(record => selectedAccount === 'all' || recordAccountKey(record) === selectedAccount);
    const resolveFx = createFxResolver(records);
    records.forEach(record => {
      const type = `${record.type || ''} ${record.fields?.buySell || ''} ${record.fields?.type || ''}`.toLowerCase();
      const buy = /(^|\b)buy(\b|$)/.test(type);
      const sell = /(^|\b)sell(\b|$)|liquidat|redemption|matur|expired|delisted|merger.*cash/.test(type);
      const asset = String(record.symbol || '').trim();
      if ((!buy && !sell) || !asset) return;
      const assetKey = asset.toUpperCase();
      const parsedQuantity = n(record.quantity || record.fields?.quantity);
      const quantity = Number.isFinite(parsedQuantity) ? Math.abs(parsedQuantity) : 0;
      if (!grouped.has(assetKey)) grouped.set(assetKey, {asset, accounts: new Set(), units: 0, turnover: 0, cost: 0, pnl: 0, buys: 0, sells: 0, valuedTrades: 0, reportedSells: 0, reportedSellCost: 0, reportedRealized: 0});
      const item = grouped.get(assetKey);
      item.accounts.add(`${record.broker || 'Unknown'} · ${record.fields?.accountLabel || record.fields?.statementSlot || 'Default'}`);
      item.units += (buy ? 1 : -1) * quantity;
      item.turnover += quantity;
      if (buy) item.buys += 1;
      if (sell) item.sells += 1;
      const rate = resolveFx(record);
      let cash = n(record.amount || record.fields?.netCash || record.fields?.proceeds);
      if (!Number.isFinite(cash)) {
        const price = n(record.fields?.tradePrice);
        if (Number.isFinite(quantity) && price > 0) cash = quantity * price;
      }
      if (!Number.isFinite(cash) || !(rate > 0)) return;
      cash = (buy ? -1 : 1) * Math.abs(cash) * rate;
      item.valuedTrades += 1;
      item.pnl += cash;
      if (buy) item.cost += Math.abs(cash);
      if (sell) {
        const reportedCost = Math.abs(n(record.fields?.costBasis || record.fields?.costBasisMoney));
        if (reportedCost > 0) {
          item.reportedSells += 1;
          item.reportedSellCost += reportedCost * rate;
          item.reportedRealized += cash - reportedCost * rate;
        }
      }
    });
    return [...grouped.values()].filter(item => !openAssets.has(item.asset.toUpperCase()) && item.sells > 0).map(item => {
      const useReportedCost = item.reportedSells === item.sells;
      const cost = useReportedCost ? item.reportedSellCost : item.cost;
      const pnl = useReportedCost ? item.reportedRealized : item.buys > 0 && item.valuedTrades ? item.pnl : NaN;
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
    const open = openAssetRows();
    const closed = closedAssetRows(open);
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
    const activeColumn = columns.find(column => column.key === detailSortKey) || columns.at(-1);
    const sortedRows = rows.slice().sort((a, b) => {
      const aValue = activeColumn.value(a);
      const bValue = activeColumn.value(b);
      const aMissing = activeColumn.text ? !String(aValue || '').trim() : !Number.isFinite(aValue);
      const bMissing = activeColumn.text ? !String(bValue || '').trim() : !Number.isFinite(bValue);
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      let result = activeColumn.text
        ? String(aValue).localeCompare(String(bValue), undefined, {numeric: true, sensitivity: 'base'})
        : aValue - bValue;
      if (!result) result = a.asset.localeCompare(b.asset, undefined, {numeric: true, sensitivity: 'base'});
      return detailSortDirection === 'desc' ? -result : result;
    });
    wrapper.innerHTML = `<div class="asset-report-head"><div><h2>Asset P&amp;L report</h2><p>Select any column heading to sort the report.</p></div><span>${rows.length} assets</span></div>${table(columns.map(column => column.label), sortedRows.map(row => [row.asset, row.status === 'open' ? 'Open' : 'Closed', row.accounts, euro(row.cost), euro(row.value), returnValue(row)]))}`;
    wrapper.querySelectorAll('thead th').forEach((heading, index) => {
      const column = columns[index];
      const active = column.key === detailSortKey;
      heading.setAttribute('aria-sort', active ? (detailSortDirection === 'asc' ? 'ascending' : 'descending') : 'none');
      heading.innerHTML = `<button type="button" class="asset-sort-button" data-asset-sort="${column.key}" aria-label="Sort by ${esc(column.label)}${active ? `, currently ${detailSortDirection === 'asc' ? 'ascending' : 'descending'}` : ''}"><span>${esc(column.label)}</span><i aria-hidden="true">${active ? (detailSortDirection === 'asc' ? '↑' : '↓') : '↕'}</i></button>`;
    });
    wrapper.querySelectorAll('[data-asset-sort]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.assetSort;
      if (detailSortKey === key) detailSortDirection = detailSortDirection === 'asc' ? 'desc' : 'asc';
      else {
        detailSortKey = key;
        detailSortDirection = ['asset', 'status'].includes(key) ? 'asc' : 'desc';
      }
      renderAssetPerformance();
    }));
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
    const totalPnl = rows.reduce((total, row) => total + (Number.isFinite(row.pnl) ? row.pnl : 0), 0);
    const totalCost = rows.reduce((total, row) => total + (Number.isFinite(row.cost) ? row.cost : 0), 0);
    const aggregatePercent = totalCost ? totalPnl / totalCost : NaN;
    const valuedRows = rows.filter(row => Number.isFinite(row.pnl));
    const gains = valuedRows.filter(row => row.pnl >= 0).length;
    section.replaceChildren();
    const hero = document.createElement('div');
    hero.className = 'asset-performance-hero';
    const aggregate = returnMode === 'absolute' ? formatPnl(totalPnl) : formatPercent(aggregatePercent);
    hero.innerHTML = `<div><span class="eyebrow">Holdings attribution</span><h2>Asset performance</h2><p>Open unrealized and closed trade-attributed P&amp;L from imported portfolio records.</p></div><div class="asset-performance-total"><span>${returnMode === 'absolute' ? 'Attributed asset P&L' : 'Aggregate asset return'}</span><strong class="${totalPnl < 0 ? 'negative' : 'positive'}">${aggregate}</strong><small>${gains} gaining · ${valuedRows.length - gains} losing${valuedRows.length < rows.length ? ` · ${rows.length - valuedRows.length} unvalued` : ''}</small></div>`;
    const controls = document.createElement('div');
    controls.className = 'asset-view-controls';
    controls.innerHTML = '<div class="asset-control-group"><span>Report view</span><div class="asset-view-buttons" role="group" aria-label="Asset performance report view"><button type="button" data-asset-view-button="heatmap">Heatmap</button><button type="button" data-asset-view-button="detailed">Detailed report</button></div></div><div class="asset-control-group"><span>Returns</span><div class="asset-view-buttons" role="group" aria-label="Return display"><button type="button" data-asset-return-button="absolute">Absolute</button><button type="button" data-asset-return-button="percentage">Percentage</button></div></div><div class="asset-control-group"><span>Positions</span><div class="asset-view-buttons" role="group" aria-label="Position status"><button type="button" data-asset-position-button="all">All</button><button type="button" data-asset-position-button="open">Open</button><button type="button" data-asset-position-button="closed">Closed</button></div></div>';
    const accountFilter = document.createElement('div');
    accountFilter.className = 'asset-account-filter';
    const accountKeys = [...new Set(imported.filter(record => record.fields?.accountLabel || record.fields?.statementSlot).map(recordAccountKey))].sort();
    accountFilter.innerHTML = `<div><span class="eyebrow">Portfolio scope</span><strong>Account</strong></div><div class="asset-account-buttons"><button type="button" data-asset-account="all" aria-pressed="${selectedAccount === 'all'}">All accounts</button>${accountKeys.map(key => `<button type="button" data-asset-account="${esc(key)}" aria-pressed="${selectedAccount === key}">${esc(accountName(key).label)}</button>`).join('')}</div>`;
    const reconciliation = document.createElement('p');
    reconciliation.className = 'asset-return-note';
    reconciliation.textContent = 'Asset P&L is security-attributed. Folio total return is NAV-based and also includes dividends, interest, cash and FX changes, taxes, and costs that are not assigned to an asset; the totals can therefore differ.';
    section.append(hero, accountFilter, controls, reconciliation, heatmap(rows), detailedReport(rows));
    accountFilter.querySelectorAll('[data-asset-account]').forEach(button => button.addEventListener('click', () => {
      selectedAccount = button.dataset.assetAccount;
      renderAssetPerformance();
    }));
    controls.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      if (button.dataset.assetViewButton) {
        selectedView = button.dataset.assetViewButton;
        applyView();
        return;
      }
      if (button.dataset.assetReturnButton) {
        returnMode = button.dataset.assetReturnButton;
        if (detailSortKey === 'return') detailSortDirection = 'desc';
      }
      if (button.dataset.assetPositionButton) positionScope = button.dataset.assetPositionButton;
      renderAssetPerformance();
    }));
    applyView();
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
    renderAssetPerformance();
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
  refresh = () => {
    previousRefresh();
    if (!section.hidden) renderAssetPerformance();
  };
})();
