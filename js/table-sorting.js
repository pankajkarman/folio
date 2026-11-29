const tableTextOrder = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});

function tableNumber(value) {
  let text = String(value ?? '').trim().replace(/^\((.+)\)$/, '-$1').replace(/[$€£\s]/g, '').replace('−', '-');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
  return text ? Number(text) : NaN;
}

function tableDateValue(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(?:[;T ,]+(\d{2}):?(\d{2})(?::?(\d{2}))?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/i);
  if (match) {
    const [, year, month, date, hour = '00', minute = '00', second = '00', fraction = '', zone = 'Z'] = match;
    return Date.parse(`${year}-${month}-${date}T${hour}:${minute}:${second}${fraction}${zone}`);
  }
  const dayFirst = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(.*)$/);
  if (dayFirst && Number(dayFirst[1]) > 12) {
    const [, date, month, year, time] = dayFirst;
    return Date.parse(`${month}/${date}/${year}${time}`);
  }
  return Date.parse(text);
}

function sortTableRows(rows, columns, sort, compareTies = () => 0) {
  const column = columns.find(option => option.key === sort.key);
  if (!column) return rows;

  const direction = sort.direction === 'asc' ? 1 : -1;
  return rows.map(row => {
    const value = column.value(row);
    const missing = column.text ? !String(value ?? '').trim() : !Number.isFinite(value);
    return {row, value, missing};
  }).sort((left, right) => {
    if (left.missing !== right.missing) return left.missing ? 1 : -1;
    const comparison = left.missing ? 0 : column.text
      ? tableTextOrder.compare(left.value, right.value) : left.value - right.value;
    return direction * (comparison || compareTies(left.row, right.row));
  }).map(entry => entry.row);
}

function bindTableSorting(table, columns, sort, onSort) {
  const headers = table.tHead.rows[0].cells;
  const renderHeadings = () => columns.forEach((column, index) => {
    const heading = headers[index];
    const active = column.key === sort.key;
    const ascending = sort.direction === 'asc';
    const order = ascending ? 'ascending' : 'descending';
    heading.classList.add('sortable-heading');
    heading.scope = 'col';
    if (active) heading.setAttribute('aria-sort', order);
    else heading.removeAttribute('aria-sort');
    heading.innerHTML = `<button type="button" class="asset-sort-button" data-sort-column="${column.key}"
      aria-label="Sort by ${esc(column.sortLabel || column.label)}${active ? `, currently ${order}` : ''}">
      <span>${esc(column.label)}</span><i aria-hidden="true">${active ? (ascending ? '↑' : '↓') : '↕'}</i></button>`;
    const button = heading.firstElementChild;
    button.onclick = () => {
      const hadFocus = document.activeElement === button;
      const scrollLeft = table.parentElement.scrollLeft;
      sort.direction = active ? (ascending ? 'desc' : 'asc') : column.text ? 'asc' : 'desc';
      sort.key = column.key;
      const nextTable = onSort() || table;
      if (nextTable === table) renderHeadings();
      if (scrollLeft) nextTable.parentElement.scrollLeft = scrollLeft;
      if (hadFocus) nextTable.tHead.rows[0].cells[index].firstElementChild.focus({preventScroll: true});
    };
  });
  renderHeadings();
}
