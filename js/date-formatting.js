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
    const headers = [...table.querySelectorAll('thead th')].map(header =>
      (header.querySelector('.asset-sort-button span') || header).textContent.trim());
    const dateColumns = headers
      .map((header, index) => dateHeaderPattern.test(header) ? index : -1)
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

    const sourceIndex = headers.findIndex(header => /^(source|details)$/i.test(header));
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

  const targetSelector = 'table, svg, .badge';
  const formatTarget = target => {
    if (target.matches('table')) {
      formatTable(target);
    } else if (target.matches('svg')) {
      target.querySelectorAll('text').forEach(label => {
        const formatted = readableDate(label.textContent);
        if (formatted && formatted !== label.textContent.trim()) label.textContent = formatted;
      });
    } else {
      const current = target.textContent;
      const formatted = current.replace(embeddedDatePattern, match => readableDate(match));
      if (formatted !== current) target.textContent = formatted;
    }
  };

  const main = document.querySelector('main');
  if (!main) return;
  const pending = new Set();
  const options = {childList: true, subtree: true};
  let frame = 0;
  const observer = new MutationObserver(records => {
    for (const {target, addedNodes} of records) {
      const existing = target.closest?.(targetSelector);
      if (existing) pending.add(existing);
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches(targetSelector)) pending.add(node);
        else node.querySelectorAll(targetSelector).forEach(item => pending.add(item));
      }
    }
    if (!pending.size || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      observer.disconnect();
      try {
        for (const target of pending) if (target.isConnected) formatTarget(target);
      } finally {
        pending.clear();
        observer.observe(main, options);
      }
    });
  });
  main.querySelectorAll(targetSelector).forEach(formatTarget);
  observer.observe(main, options);
})();
