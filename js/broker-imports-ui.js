(() => {
  const list = document.getElementById('loadedFiles');
  const count = document.getElementById('loadedFileCount');
  const unloadAll = document.getElementById('unloadAllImports');
  if (!list || !count || !unloadAll || typeof refresh !== 'function') return;

  const importPage = document.getElementById('brokerImports');
  const loadingScreen = document.createElement('div');
  loadingScreen.className = 'import-loading-screen';
  loadingScreen.hidden = true;
  loadingScreen.setAttribute('role', 'status');
  loadingScreen.setAttribute('aria-live', 'polite');
  loadingScreen.innerHTML = '<div class="import-loading-dialog"><span class="import-loading-spinner" aria-hidden="true"></span><span class="eyebrow">Importing portfolio data</span><h2>Preparing your portfolio</h2><p data-import-loading-message>Reading the selected statement…</p><div class="import-loading-track"><span></span></div><small>Please keep this tab open. Other pages will be ready when this screen closes.</small></div>';
  importPage?.append(loadingScreen);
  const setLoadingStage = (message, stage) => {
    loadingScreen.querySelector('[data-import-loading-message]').textContent = message;
    loadingScreen.dataset.stage = String(stage);
  };

  const commitImport = document.getElementById('commitImport');
  const statementInput = document.getElementById('statementFile');
  let deferCommitRefresh = false;
  if (commitImport && statementInput?.onchange) {
    commitImport.hidden = true;
    commitImport.setAttribute('aria-hidden', 'true');
    const recordIdentity = record => [
      record.broker,
      record.date,
      record.type,
      record.symbol,
      record.quantity,
      record.amount,
      record.currency,
      record.fee,
      ledgerAccount(record),
      record.fields?.tradeID,
      record.fields?.transactionID,
      record.fields?.conid,
      record.fields?.reportDate,
      record.fields?.periodBoundary
    ].map(value => String(value ?? '')).join('\u001f');
    commitImport.onclick = () => {
      const mfKeys = mfCentralTradeKeys([...imported, ...pending]);
      const keyFor = record => mfKeys.get(record) || recordIdentity(record);
      const seen = new Map(imported.map(record => [keyFor(record), record]));
      let added = 0;
      let duplicates = 0;
      let updated = 0;
      pending.forEach(record => {
        const key = keyFor(record);
        const existing = seen.get(key);
        if (existing) {
          const fields = existing.fields || (existing.fields = {});
          const detailFields = ['description', 'date', 'baseCurrency', 'fifoPnlRealized', 'fifoPnlRealizedInBase', 'fifoPnlUnrealized', 'openCloseIndicator', 'multiplier'];
          if (record.broker === mfCentralBroker) detailFields.push('mfSignedUnits', 'mfBalanceUnits', 'mfCashFlow', 'tradePrice', 'netCash', 'mfPortfolioDetails', 'mfPortfolioCutoff');
          const missing = detailFields
            .filter(field => (fields[field] == null || fields[field] === '') && record.fields?.[field] != null && record.fields[field] !== '');
          missing.forEach(field => { fields[field] = record.fields[field]; });
          const amountRecovered = mfKeys.has(record) && existing.amount === '' && Number.isFinite(n(record.amount));
          if (amountRecovered) existing.amount = record.amount;
          const completedSnapshot = record.fields?.mfPortfolioDetails && record.fields.partialSnapshot === false && fields.partialSnapshot !== false;
          if (completedSnapshot) fields.partialSnapshot = false;
          if (missing.length || amountRecovered || completedSnapshot) updated += 1;
          else duplicates += 1;
          return;
        }
        imported.push(record);
        seen.set(key, record);
        added += 1;
      });
      const status = document.getElementById('importStatus');
      let mfStatus = '';
      if (pending.some(record => record.broker === mfCentralBroker)) {
        const holdings = pending.filter(record => record.fields?.mfPortfolioDetails && record.symbol && n(record.quantity) > 0);
        const valued = holdings.filter(record => Number.isFinite(n(record.fields.positionValue))).length;
        mfStatus = holdings.length ? ` Portfolio Details supplied ${holdings.length} open holdings, ${valued} with current values.`
          : ' No open holdings were found in Portfolio Details.';
      }
      try {
        localStorage.setItem('folio-statements-v1', JSON.stringify(imported));
        if (status) status.textContent = `${added} records loaded; ${duplicates} duplicates skipped.${updated ? ` Updated details for ${updated} saved records.` : ''}${mfStatus}`;
      } catch {
        if (status) status.textContent = `${added} records loaded in memory; browser storage is full or unavailable.`;
      }
      pending = [];
      pendingXML = false;
      commitImport.disabled = true;
      document.getElementById('previewRows').innerHTML = '';
      statementInput.value = '';
      if (typeof showImports === 'function') showImports();
      if (!deferCommitRefresh) refresh();
    };
    const previousStatementChange = statementInput.onchange;
    statementInput.onchange = async event => {
      const status = document.getElementById('importStatus');
      const importCard = statementInput.closest('.import-card');
      statementInput.disabled = true;
      importCard?.setAttribute('aria-busy', 'true');
      loadingScreen.hidden = false;
      setLoadingStage('Reading and validating the selected statement…', 1);
      if (status) status.textContent = 'Reading and validating the selected statement…';
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      try {
        await previousStatementChange.call(statementInput, event);
        if (commitImport.disabled) return;
        setLoadingStage('Saving recognized records in this browser…', 2);
        if (status) status.textContent = 'Saving recognized records…';
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        deferCommitRefresh = true;
        try { commitImport.click(); }
        finally { deferCommitRefresh = false; }
        renderLoadedFiles();
        setLoadingStage('Calculating holdings, performance, and reports…', 3);
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        refresh();
        setLoadingStage('Portfolio pages are ready.', 4);
        await new Promise(resolve => requestAnimationFrame(resolve));
      } finally {
        statementInput.disabled = false;
        importCard?.removeAttribute('aria-busy');
        loadingScreen.hidden = true;
      }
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
          records: [],
          firstDate: '',
          lastDate: ''
        });
      }
      const group = grouped.get(key);
      group.records.push(record);
      const date = String(record.date || '').slice(0, 10);
      if (date && (!group.firstDate || date < group.firstDate)) group.firstDate = date;
      if (date && (!group.lastDate || date > group.lastDate)) group.lastDate = date;
    });
    return [...grouped.values()].sort((a, b) => {
      return b.lastDate.localeCompare(a.lastDate) || (a.source || '').localeCompare(b.source || '');
    });
  };

  const priceGroups = () => {
    const metadata = readPriceMetadata();
    return Object.entries(uploadedPrices).map(([series, values]) => {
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
      delete uploadedPrices[group.series];
      if (Object.keys(uploadedPrices).length) localStorage.setItem('folio-prices-v9', JSON.stringify(uploadedPrices));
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
      empty.textContent = 'No files loaded. Reports show the demo portfolio.';
      list.append(empty);
      return;
    }

    items.forEach(group => {
      const dates = group.kind === 'price'
        ? group.dates
        : [group.firstDate, group.lastDate].filter(Boolean);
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
      state.textContent = usingDemoPortfolio() ? 'Saved' : 'In use';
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
      const loaded = await previousPriceChange.call(priceInput, event);
      if (!file || !series || !loaded) return;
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
