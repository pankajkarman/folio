(() => {
  const controls = document.querySelector('.transaction-controls');
  if (!controls || typeof transactionRecords !== 'function' || typeof renderTransactionBatch !== 'function') return;

  let selectedType = 'all';
  let selectedCurrency = 'all';
  let selectedBroker = 'all';
  const baseTransactionRecords = transactionRecords;

  const transactionType = record => String(record.type || 'Unknown').trim() || 'Unknown';
  const transactionTypeKey = record => transactionType(record).toLocaleLowerCase();

  transactionRecords = () => baseTransactionRecords().filter(record => {
    const typeMatches = selectedType === 'all' || transactionTypeKey(record) === selectedType;
    const currencyMatches = selectedCurrency === 'all' || String(record.currency || '—') === selectedCurrency;
    const brokerMatches = selectedBroker === 'all' || String(record.broker || '—') === selectedBroker;
    return typeMatches && currencyMatches && brokerMatches;
  });

  const baseRenderTransactionBatch = renderTransactionBatch;
  renderTransactionBatch = reset => {
    baseRenderTransactionBatch(reset);
    const table = document.querySelector('#activity table');
    const dateHeader = table?.querySelector('thead th:first-child');
    if (dateHeader) dateHeader.textContent = 'Date & time';
    table?.querySelectorAll('tbody tr').forEach(row => {
      const cell = row.cells[0];
      if (cell && typeof formatTransactionDate === 'function') {
        cell.textContent = formatTransactionDate(cell.textContent);
      }
    });
  };

  const group = document.createElement('div');
  group.className = 'transaction-detail-filters';
  group.innerHTML = `
    <div class="filter-group transaction-type-filter">
      <span>Transaction type</span>
      <div class="filter-buttons" data-transaction-types></div>
    </div>
    <div class="transaction-select-filters">
      <label>Currency <select data-transaction-currency aria-label="Filter transactions by currency"></select></label>
      <label>Broker <select data-transaction-broker aria-label="Filter transactions by broker"></select></label>
    </div>`;
  controls.append(group);

  const currencySelect = group.querySelector('[data-transaction-currency]');
  const brokerSelect = group.querySelector('[data-transaction-broker]');
  const typeButtons = group.querySelector('[data-transaction-types]');

  const renderTypeButtons = records => {
    const types = new Map();
    records.forEach(record => types.set(transactionTypeKey(record), transactionType(record)));
    const orderedTypes = [...types].sort((a, b) => a[1].localeCompare(b[1]));
    if (selectedType !== 'all' && !types.has(selectedType)) selectedType = 'all';
    typeButtons.replaceChildren();
    for (const [value, label] of [['all', 'All types'], ...orderedTypes]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.transactionType = value;
      button.textContent = label;
      button.setAttribute('aria-pressed', String(value === selectedType));
      button.addEventListener('click', () => {
        selectedType = value;
        typeButtons.querySelectorAll('button').forEach(item => {
          item.setAttribute('aria-pressed', String(item === button));
        });
        renderTransactionBatch(true);
      });
      typeButtons.append(button);
    }
  };

  const setOptions = (select, values, selected, allLabel) => {
    select.replaceChildren();
    for (const [value, label] of [['all', allLabel], ...values.map(value => [value, value])]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.selected = value === selected;
      select.append(option);
    }
  };

  const refreshOptions = () => {
    const records = baseTransactionRecords();
    renderTypeButtons(records);
    const currencies = [...new Set(records.map(record => String(record.currency || '—')))].sort();
    const brokers = [...new Set(records.map(record => String(record.broker || '—')))].sort();
    if (selectedCurrency !== 'all' && !currencies.includes(selectedCurrency)) selectedCurrency = 'all';
    if (selectedBroker !== 'all' && !brokers.includes(selectedBroker)) selectedBroker = 'all';
    setOptions(currencySelect, currencies, selectedCurrency, 'All currencies');
    setOptions(brokerSelect, brokers, selectedBroker, 'All brokers');
  };

  currencySelect.addEventListener('change', () => {
    selectedCurrency = currencySelect.value;
    renderTransactionBatch(true);
  });
  brokerSelect.addEventListener('change', () => {
    selectedBroker = brokerSelect.value;
    renderTransactionBatch(true);
  });

  const refreshTransactions = () => {
    if (document.getElementById('transactions').hidden) return;
    refreshOptions();
    renderTransactionBatch(true);
  };
  document.addEventListener('portfolioaccountchange', refreshTransactions);
  const previousRefresh = refresh;
  refresh = () => {
    previousRefresh();
    refreshTransactions();
  };

  refreshOptions();
  renderTransactionBatch(true);
})();
