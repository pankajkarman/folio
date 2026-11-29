(() => {
  const scope = document.getElementById('portfolioScope');
  const buttons = scope.querySelector('.global-account-buttons');
  const navigation = document.getElementById('pageNav');
  const currentPage = () => navigation.querySelector('.active')?.dataset.page || 'Overview';
  const demoBanner = document.getElementById('demoBanner');
  let demoMode = usingDemoPortfolio();
  let overviewAccount = portfolioAccount;

  function showAccounts() {
    const keys = [...new Set(portfolioLedger().map(ledgerAccountKey))].sort();
    if (portfolioAccount !== 'all' && !keys.includes(portfolioAccount)) portfolioAccount = 'all';
    if ([...buttons.children].map(button => button.dataset.portfolioAccount).join('\n') !== ['all', ...keys].join('\n')) {
      buttons.replaceChildren(...['all', ...keys].map(key => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.portfolioAccount = key;
        button.textContent = key === 'all' ? 'All accounts' : key.slice(key.indexOf('|') + 1);
        return button;
      }));
    }
    for (const button of buttons.children) {
      button.setAttribute('aria-pressed', String(button.dataset.portfolioAccount === portfolioAccount));
    }
  }

  const calculate = analyticsModel;
  analyticsModel = (range = 'all') => {
    if (!portfolioRenderCache) return calculate(range);
    const models = portfolioRenderCache.models;
    if (!models.has(range)) models.set(range, calculate(range));
    return models.get(range);
  };

  const renderPerformance = renderAnalyticsExperience;
  renderAnalyticsExperience = (range = analyticsRange) => withPortfolioRender(() => renderPerformance(range));

  const refreshData = refresh;
  refresh = () => withPortfolioRender(() => {
    const demo = usingDemoPortfolio();
    demoBanner.hidden = !demo;
    if (demo !== demoMode) {
      demoMode = demo;
      portfolioAccount = 'all';
      document.dispatchEvent(new Event('portfoliosourcechange'));
    }
    showAccounts();
    refreshData();
    overviewAccount = portfolioAccount;
    if (currentPage() === 'Analytics') renderAnalyticsExperience(analyticsRange);
    if (currentPage() === 'Dividends') renderDividends();
  });

  function refreshPage(page) {
    if (page === 'Analytics') renderAnalyticsExperience(analyticsRange);
    if (page === 'Dividends') renderDividends();
    if (page === 'Broker imports') renderWarnings();
    if (['Overview', 'Holdings'].includes(page) && overviewAccount !== portfolioAccount) refresh();
  }

  buttons.addEventListener('click', event => {
    const button = event.target.closest('button[data-portfolio-account]');
    if (!button || button.dataset.portfolioAccount === portfolioAccount) return;
    portfolioAccount = button.dataset.portfolioAccount;
    for (const option of buttons.children) option.setAttribute('aria-pressed', String(option === button));
    withPortfolioRender(() => {
      refreshPage(currentPage());
      document.dispatchEvent(new Event('portfolioaccountchange'));
    });
  });

  navigation.addEventListener('click', event => {
    const button = event.target.closest('button[data-page]');
    if (!button) return;
    withPortfolioRender(() => {
      refreshPage(button.dataset.page);
      if (button.dataset.page === 'Transactions') document.dispatchEvent(new Event('portfolioaccountchange'));
    });
  });

  document.getElementById('openBrokerImport').onclick = () => {
    navigation.querySelector('[data-page="Broker imports"]').click();
    document.getElementById('statementFile').focus();
  };
  refresh();
})();
