(() => {
  const list = document.getElementById('loadedFiles');
  const count = document.getElementById('loadedFileCount');
  const unloadAll = document.getElementById('unloadAllImports');
  if (!list || !count || !unloadAll || typeof refresh !== 'function') return;

  const commitImport = document.getElementById('commitImport');
  const statementInput = document.getElementById('statementFile');
  if (commitImport && statementInput?.onchange) {
    commitImport.hidden = true;
    commitImport.setAttribute('aria-hidden', 'true');
    const previousStatementChange = statementInput.onchange;
    statementInput.onchange = async event => {
      await previousStatementChange.call(statementInput, event);
      if (!commitImport.disabled) commitImport.click();
    };
  }

  const brokerImports = document.getElementById('brokerImports');
  const warnings = document.getElementById('warnings');
  const warningsNav = document.querySelector('nav button[data-page="Warnings"]');
  if (brokerImports && warnings) {
    warningsNav?.remove();
    warnings.classList.add('embedded-warnings');
    brokerImports.append(warnings);
    document.querySelectorAll('nav button').forEach(button => {
      button.addEventListener('click', () => {
        warnings.hidden = button.dataset.page !== 'Broker imports';
      });
    });
    warnings.hidden = true;
  }

  const priceMetadataKey = 'folio-price-files-v1';
  const readPriceMetadata = () => {
    try { return JSON.parse(localStorage.getItem(priceMetadataKey)) || {}; }
    catch { return {}; }
  };
  const writePriceMetadata = metadata => {
    try {
      if (Object.keys(metadata).length) localStorage.setItem(priceMetadataKey, JSON.stringify(metadata));
      else localStorage.removeItem(priceMetadataKey);
    } catch {}
  };

  const sourceName = record => String(record.sourceFile || '').trim();
  const groupKey = record => `${record.broker || 'Unknown'}\u0000${sourceName(record) || '__legacy__'}`;

  const brokerGroups = () => {
    const grouped = new Map();
    imported.forEach(record => {
      const key = groupKey(record);
      if (!grouped.has(key)) {
        grouped.set(key, {
          kind: 'broker',
          key,
          broker: String(record.broker || 'Unknown'),
          source: sourceName(record),
          records: []
        });
      }
      grouped.get(key).records.push(record);
    });
    return [...grouped.values()].sort((a, b) => {
      const aDate = a.records.map(record => String(record.date || '')).sort().at(-1) || '';
      const bDate = b.records.map(record => String(record.date || '')).sort().at(-1) || '';
      return bDate.localeCompare(aDate) || (a.source || '').localeCompare(b.source || '');
    });
  };

  const priceGroups = () => {
    const metadata = readPriceMetadata();
    return Object.entries(prices).map(([series, values]) => {
      const dates = Object.keys(values || {}).sort();
      return {
        kind: 'price',
        key: `price\u0000${series}`,
        series,
        source: String(metadata[series]?.source || '').trim(),
        dates,
        observations: dates.length
      };
    }).sort((a, b) => (b.dates.at(-1) || '').localeCompare(a.dates.at(-1) || '') || a.series.localeCompare(b.series));
  };

  const groups = () => [...priceGroups(), ...brokerGroups()];

  const formatWarnings = () => {
    document.querySelectorAll('#brokerImports > #warnings .warnings-list li').forEach(item => {
      item.classList.toggle('warning-clear', /^No\b/i.test(item.textContent.trim()));
    });
  };

  const persist = () => {
    if (imported.length) localStorage.setItem('folio-statements-v1', JSON.stringify(imported));
    else localStorage.removeItem('folio-statements-v1');
  };

  const updateAfterUnload = message => {
    persist();
    if (typeof showImports === 'function') showImports();
    const status = document.getElementById('importStatus');
    if (status) status.textContent = message;
    refresh();
  };

  const unloadGroup = group => {
    if (group.kind === 'price') {
      const label = group.source || group.series;
      if (!confirm(`Unload ${label}? The ${group.series} series will be removed from valuations and charts.`)) return;
      delete prices[group.series];
      if (Object.keys(prices).length) localStorage.setItem('folio-prices-v9', JSON.stringify(prices));
      else localStorage.removeItem('folio-prices-v9');
      const metadata = readPriceMetadata();
      delete metadata[group.series];
      writePriceMetadata(metadata);
      const status = document.getElementById('priceStatus');
      if (status) status.textContent = `${label} unloaded.`;
      refresh();
      return;
    }
    const label = group.source || `${group.broker} legacy import`;
    if (!confirm(`Unload ${label}? Its ${group.records.length} records will be removed from this portfolio.`)) return;
    const key = group.key;
    const retained = imported.filter(record => groupKey(record) !== key);
    // Preserve the shared array identity. Several refresh/account-filter layers
    // retain a reference to it and could otherwise restore the unloaded rows.
    imported.splice(0, imported.length, ...retained);
    updateAfterUnload(`${label} unloaded. ${imported.length} broker records remain in use.`);
  };

  const renderLoadedFiles = () => {
    const items = groups();
    count.textContent = `${items.length} ${items.length === 1 ? 'file' : 'files'}`;
    unloadAll.disabled = !imported.length;
    list.replaceChildren();

    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'loaded-files-empty';
      empty.textContent = 'No broker or market history files are loaded.';
      list.append(empty);
      return;
    }

    items.forEach(group => {
      const dates = group.kind === 'price'
        ? group.dates
        : group.records.map(record => String(record.date || '').slice(0, 10)).filter(Boolean).sort();
      const dateRange = dates.length ? (dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} – ${dates.at(-1)}`) : 'Dates unavailable';
      const item = document.createElement('article');
      item.className = 'loaded-file';

      const main = document.createElement('div');
      main.className = 'loaded-file-main';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.className = 'loaded-file-name';
      name.textContent = group.kind === 'price'
        ? (group.source || `${group.series} history`)
        : (group.source || 'Legacy import · filename unavailable');
      const meta = document.createElement('span');
      meta.className = 'loaded-file-meta';
      meta.textContent = group.kind === 'price'
        ? `Market & NAV history · ${group.series} · ${group.observations} observations · ${dateRange}`
        : `${group.broker} · ${group.records.length} records · ${dateRange}`;
      const state = document.createElement('span');
      state.className = 'loaded-file-state';
      state.textContent = 'In use';
      details.append(name, meta);
      main.append(details, state);

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'file-unload';
      button.textContent = 'Unload';
      button.setAttribute('aria-label', `Unload ${name.textContent}`);
      button.addEventListener('click', () => unloadGroup(group));
      item.append(main, button);
      list.append(item);
    });
  };

  unloadAll.addEventListener('click', () => {
    if (!imported.length || !confirm(`Unload all ${imported.length} broker records? Price history will be kept.`)) return;
    imported.length = 0;
    updateAfterUnload('All broker data unloaded. Price history was kept.');
  });

  const priceInput = document.getElementById('priceFile');
  if (priceInput?.onchange) {
    const previousPriceChange = priceInput.onchange;
    priceInput.onchange = async event => {
      const file = event.target.files?.[0];
      const series = document.getElementById('seriesKey')?.value.trim().toUpperCase();
      await previousPriceChange.call(priceInput, event);
      if (!file || !series || !prices[series]) return;
      const metadata = readPriceMetadata();
      metadata[series] = {source: file.name.slice(0, 160)};
      writePriceMetadata(metadata);
      renderLoadedFiles();
    };
  }

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    renderLoadedFiles();
    formatWarnings();
  };

  renderLoadedFiles();
  formatWarnings();
})();
