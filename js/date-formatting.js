(() => {
  const rawDatePattern = /^\d{4}(?:-?\d{2}){2}(?:[;T ,]+\d{2}:?\d{2}(?::?\d{2})?)?$/;
  const embeddedDatePattern = /(\d{4}(?:-?\d{2}){2}(?:[;T ,]+\d{2}:?\d{2}(?::?\d{2})?)?)(?!\d)/g;
  const dateHeaderPattern = /^(date(?:\s*&\s*time)?|peak|trough|recovery|report date|trade date|settlement date)$/i;

  const readableDate = value => {
    const text = String(value ?? '').trim();
    if (!rawDatePattern.test(text) || typeof formatTransactionDate !== 'function') return text;
    return formatTransactionDate(text);
  };

  const formatTable = table => {
    const headers = [...table.querySelectorAll('thead th')];
    const dateColumns = headers
      .map((header, index) => dateHeaderPattern.test(header.textContent.trim()) ? index : -1)
      .filter(index => index >= 0);

    if (dateColumns.length) {
      table.querySelectorAll('tbody tr').forEach(row => {
        dateColumns.forEach(index => {
          const cell = row.cells[index];
          if (!cell) return;
          const formatted = readableDate(cell.textContent);
          if (formatted && formatted !== cell.textContent.trim()) cell.textContent = formatted;
        });
      });
    }

    const sourceIndex = headers.findIndex(header => /^(source|details)$/i.test(header.textContent.trim()));
    if (sourceIndex >= 0) {
      table.querySelectorAll('tbody tr').forEach(row => {
        const cell = row.cells[sourceIndex];
        if (!cell) return;
        const current = cell.textContent;
        const formatted = current.replace(embeddedDatePattern, match => readableDate(match));
        if (formatted !== current) cell.textContent = formatted;
      });
    }
  };

  const formatDates = () => {
    document.querySelectorAll('main table').forEach(formatTable);

    document.querySelectorAll('main svg text').forEach(label => {
      const formatted = readableDate(label.textContent);
      if (formatted && formatted !== label.textContent.trim()) label.textContent = formatted;
    });

    document.querySelectorAll('main .badge').forEach(badge => {
      const current = badge.textContent;
      const formatted = current.replace(embeddedDatePattern, match => readableDate(match));
      if (formatted !== current) badge.textContent = formatted;
    });
  };

  let pending = false;
  const scheduleFormatting = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      formatDates();
    });
  };

  const main = document.querySelector('main');
  if (main) new MutationObserver(scheduleFormatting).observe(main, {childList: true, subtree: true});
  formatDates();
})();
