(() => {
  const summary = document.getElementById('portfolioPnl');
  const percent = document.getElementById('percent');
  const gain = document.getElementById('gain');
  const totalCard = document.getElementById('total')?.closest('.card');
  const cashCard = document.getElementById('cashTotal')?.closest('.card');
  if (!summary || !percent || !gain) return;

  if (totalCard) {
    totalCard.dataset.tip = 'Latest NAV when available, or valued securities plus available cash balances. P&L is market value minus cost basis.';
  }
  if (cashCard) {
    cashCard.dataset.tip = 'Cash balances across imported accounts, converted to euros. Revolut balances are estimated from imported transactions.';
  }

  const updateSign = () => {
    const value = Number.parseFloat(percent.textContent);
    summary.dataset.sign = Number.isFinite(value) ? (value < 0 ? 'negative' : value > 0 ? 'positive' : 'neutral') : 'neutral';
    summary.setAttribute('aria-label', `Unrealized profit and loss: ${percent.textContent} (${gain.textContent})`);
  };

  new MutationObserver(updateSign).observe(summary, {childList: true, characterData: true, subtree: true});
  updateSign();

  const parseMoney = value => {
    const cleaned = String(value || '').replace(/[^0-9,.-]/g, '').replace(/,/g, '');
    const parsed = cleaned ? Number(cleaned) : NaN;
    return Number.isFinite(parsed) ? parsed : NaN;
  };

  const addAccountPnlPercent = () => {
    const accountCard = [...document.querySelectorAll('#homeAnalytics > .card')]
      .find(card => card.querySelector('h2')?.textContent.trim() === 'Account-wise values');
    const table = accountCard?.querySelector('table');
    if (!table) return;
    const headers = [...table.querySelectorAll('thead th')];
    if (headers.some(header => header.textContent.trim() === 'PnL %')) return;
    const costIndex = headers.findIndex(header => header.textContent.trim() === 'Cost basis');
    const pnlIndex = headers.findIndex(header => header.textContent.trim() === 'Unrealized PnL');
    if (costIndex < 0 || pnlIndex < 0) return;

    const heading = document.createElement('th');
    heading.scope = 'col';
    heading.textContent = 'PnL %';
    headers[pnlIndex].after(heading);
    table.querySelectorAll('tbody tr').forEach(row => {
      const cells = [...row.cells];
      const cost = parseMoney(cells[costIndex]?.textContent);
      const pnl = parseMoney(cells[pnlIndex]?.textContent);
      const percentValue = cost ? pnl / Math.abs(cost) : NaN;
      const cell = document.createElement('td');
      cell.className = Number.isFinite(percentValue) ? (percentValue < 0 ? 'account-pnl-negative' : percentValue > 0 ? 'account-pnl-positive' : '') : '';
      cell.textContent = Number.isFinite(percentValue) ? `${(percentValue * 100).toFixed(2)}%` : '—';
      cells[pnlIndex].after(cell);
    });
  };

  const homeAnalytics = document.getElementById('homeAnalytics');
  if (homeAnalytics) {
    new MutationObserver(addAccountPnlPercent).observe(homeAnalytics, {childList: true, subtree: true});
    addAccountPnlPercent();
  }
})();
