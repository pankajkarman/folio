(() => {
  const list = document.getElementById('loadedFiles');
  const count = document.getElementById('loadedFileCount');
  const unloadAll = document.getElementById('unloadAllImports');
  if (!list || !count || !unloadAll || typeof refresh !== 'function') return;

  const sourceName = record => String(record.sourceFile || '').trim();
  const groupKey = record => `${record.broker || 'Unknown'}\u0000${sourceName(record) || '__legacy__'}`;

  const groups = () => {
    const grouped = new Map();
    imported.forEach(record => {
      const key = groupKey(record);
      if (!grouped.has(key)) {
        grouped.set(key, {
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
    const label = group.source || `${group.broker} legacy import`;
    if (!confirm(`Unload ${label}? Its ${group.records.length} records will be removed from this portfolio.`)) return;
    const key = group.key;
    imported = imported.filter(record => groupKey(record) !== key);
    updateAfterUnload(`${label} unloaded. ${imported.length} broker records remain in use.`);
  };

  const renderLoadedFiles = () => {
    const items = groups();
    count.textContent = `${items.length} ${items.length === 1 ? 'file' : 'files'}`;
    unloadAll.disabled = !items.length;
    list.replaceChildren();

    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'loaded-files-empty';
      empty.textContent = 'No broker files are loaded.';
      list.append(empty);
      return;
    }

    items.forEach(group => {
      const dates = group.records.map(record => String(record.date || '').slice(0, 10)).filter(Boolean).sort();
      const dateRange = dates.length ? (dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} – ${dates.at(-1)}`) : 'Dates unavailable';
      const item = document.createElement('article');
      item.className = 'loaded-file';

      const main = document.createElement('div');
      main.className = 'loaded-file-main';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.className = 'loaded-file-name';
      name.textContent = group.source || 'Legacy import · filename unavailable';
      const meta = document.createElement('span');
      meta.className = 'loaded-file-meta';
      meta.textContent = `${group.broker} · ${group.records.length} records · ${dateRange}`;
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
    imported = [];
    updateAfterUnload('All broker data unloaded. Price history was kept.');
  });

  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    renderLoadedFiles();
  };

  renderLoadedFiles();
})();
