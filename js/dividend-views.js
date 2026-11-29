(() => {
  if (typeof renderDividends !== 'function' || typeof dividendRows !== 'function') return;

  let selectedView = 'detailed';
  const previousRenderDividends = renderDividends;
  const months = Array.from({length: 12}, (_, index) => new Date(2020, index, 1).toLocaleString('en', {month: 'short'}));
  const heatmapSorts = new Map();
  const heatmapColumns = [
    {key: 'year', label: 'Year', value: row => Number(row.year)},
    ...months.map((label, index) => ({key: `month-${index}`, label, value: row => row.amounts[index]})),
    {key: 'total', label: 'Total', value: row => row.total}
  ];

  const amountLabel = value => Number.isFinite(value)
    ? value.toLocaleString('en-IE', {minimumFractionDigits: 2, maximumFractionDigits: 2})
    : '—';

  const normalizedDividendDate = value => {
    const text = String(value ?? '').trim();
    let match = text.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/);
    if (match) {
      const month = Number(match[2]);
      const date = Number(match[3]);
      return month >= 1 && month <= 12 && date >= 1 && date <= 31
        ? `${match[1]}-${match[2]}-${match[3]}`
        : '';
    }

    match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (!match) return '';
    const first = Number(match[1]);
    const second = Number(match[2]);
    const date = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    if (month < 1 || month > 12 || date < 1 || date > 31) return '';
    return `${match[3]}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
  };

  const dividendAmount = value => {
    const text = String(value ?? '').trim();
    const negative = /^\(.*\)$/.test(text);
    const parsed = Number(text.replace(/[(),\s]/g, ''));
    if (!Number.isFinite(parsed)) return NaN;
    return negative ? -Math.abs(parsed) : parsed;
  };

  const buildHeatmap = rows => {
    const root = document.createElement('div');
    root.className = 'dividend-heatmap-view';
    root.dataset.dividendView = 'heatmap';

    const currencies = [...new Set(rows.map(record => record.currency || '—'))].sort();
    if (!currencies.length) {
      root.innerHTML = '<div class="card"><p>No reported dividends found.</p></div>';
      return root;
    }

    currencies.forEach(currency => {
      const currencyRows = rows.filter(record => (record.currency || '—') === currency);
      const datedRows = currencyRows
        .map(record => ({record, date: normalizedDividendDate(record.date)}))
        .filter(item => item.date);
      const years = [...new Set(datedRows.map(item => item.date.slice(0, 4)))].filter(year => /^\d{4}$/.test(year)).sort().reverse();
      const values = new Map();
      datedRows.forEach(({record, date}) => {
        const key = date.slice(0, 7);
        const value = dividendAmount(record.amount);
        if (/^\d{4}-\d{2}$/.test(key) && Number.isFinite(value)) values.set(key, (values.get(key) || 0) + value);
      });
      const finite = [...values.values()].map(Math.abs);
      const maximum = Math.max(0, ...finite);

      const card = document.createElement('section');
      card.className = 'card dividend-heatmap-card';
      const head = document.createElement('div');
      head.className = 'dividend-heatmap-head';
      head.innerHTML = `<div><h2>Monthly dividend income</h2><p>Monthly totals in the original reported currency.</p></div><span class="dividend-currency-badge">${esc(currency)}</span>`;

      const scroll = document.createElement('div');
      scroll.className = 'dividend-heatmap-scroll';
      const table = document.createElement('table');
      table.className = 'dividend-heatmap';
      table.innerHTML = `<thead><tr>${heatmapColumns.map(column => `<th>${esc(column.label)}</th>`).join('')}</tr></thead>`;
      const body = document.createElement('tbody');
      if (!years.length) {
        body.innerHTML = '<tr><td class="dividend-heatmap-empty" colspan="14">No recognizable dividend dates in these imported records.</td></tr>';
      }
      const yearRows = years.map(year => {
        const row = document.createElement('tr');
        const yearValues = months.map((_, index) => values.get(`${year}-${String(index + 1).padStart(2, '0')}`));
        const total = yearValues.filter(Number.isFinite).reduce((sum, value) => sum + value, 0);
        row.innerHTML = `<th scope="row">${year}</th>${yearValues.map(value => {
          if (!Number.isFinite(value)) return '<td class="empty">—</td>';
          const strength = maximum ? Math.min(.88, .1 + Math.abs(value) / maximum * .78) : .1;
          return `<td style="--heat:${strength};--cell-color:${strength > .58 ? '#fff' : '#173b38'}" title="${esc(`${year}: ${amountLabel(value)} ${currency}`)}">${amountLabel(value)}</td>`;
        }).join('')}<td class="year-total">${amountLabel(total)}</td>`;
        return {year, amounts: yearValues, total, element: row};
      });
      if (!heatmapSorts.has(currency)) heatmapSorts.set(currency, {key: 'year', direction: 'desc'});
      const sort = heatmapSorts.get(currency);
      const sortYears = () => {
        for (const row of sortTableRows(yearRows, heatmapColumns, sort)) body.append(row.element);
      };
      sortYears();
      table.append(body);
      bindTableSorting(table, heatmapColumns, sort, sortYears);
      scroll.append(table);

      const legend = document.createElement('div');
      legend.className = 'dividend-heatmap-legend';
      legend.innerHTML = '<span>Lower</span><i class="dividend-heatmap-scale" aria-hidden="true"></i><span>Higher monthly income</span>';
      card.append(head, scroll, legend);
      root.append(card);
    });
    return root;
  };

  const applyView = section => {
    const detailed = section.querySelector('[data-dividend-view="detailed"]');
    const heatmap = section.querySelector('[data-dividend-view="heatmap"]');
    if (detailed) detailed.hidden = selectedView !== 'detailed';
    if (heatmap) heatmap.hidden = selectedView !== 'heatmap';
    section.querySelectorAll('[data-dividend-view-button]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.dividendViewButton === selectedView));
    });
  };

  renderDividends = () => {
    previousRenderDividends();
    const section = document.getElementById('dividends');
    if (!section) return;

    const hero = section.querySelector('.dividend-hero');
    const summary = section.querySelector('.dividend-summary');
    const ledger = section.querySelector('.dividend-ledger');
    if (!hero || !summary || !ledger) return;

    const controls = document.createElement('div');
    controls.className = 'dividend-view-controls';
    controls.innerHTML = '<span>Report view</span><div class="dividend-view-buttons" role="group" aria-label="Dividend report view"><button type="button" data-dividend-view-button="heatmap">Monthly heatmap</button><button type="button" data-dividend-view-button="detailed">Detailed report</button></div>';

    const detailed = document.createElement('div');
    detailed.dataset.dividendView = 'detailed';
    detailed.append(summary, ledger);
    const heatmap = buildHeatmap(dividendRows());
    hero.after(controls, heatmap, detailed);

    controls.querySelectorAll('button').forEach(button => {
      button.addEventListener('click', () => {
        selectedView = button.dataset.dividendViewButton;
        applyView(section);
      });
    });
    applyView(section);
  };

  renderDividends();
})();
