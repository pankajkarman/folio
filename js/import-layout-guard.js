(() => {
  if (typeof refresh !== 'function') return;
  const legacyRefresh = refresh;
  const currentPerformanceRenderer = renderAnalyticsExperience;

  const renderCurrentPerformance = range => {
    currentPerformanceRenderer(range);
    const analytics = document.getElementById('analytics');
    if (analytics) analytics.dataset.layout = 'current';
  };

  refresh = () => {
    const analytics = document.getElementById('analytics');
    if (!analytics) {
      legacyRefresh();
      return;
    }

    // The original refresh routine rebuilds #analytics with the legacy report.
    // Give that routine a disposable target and keep the current report intact.
    const placeholder = document.createElement('div');
    placeholder.id = 'analytics';
    placeholder.hidden = true;
    analytics.id = 'analytics-current';
    analytics.before(placeholder);

    try {
      legacyRefresh();
    } finally {
      placeholder.remove();
      analytics.id = 'analytics';
    }

    // Render once, after every legacy refresh wrapper has finished.
    if (typeof analyticsRange !== 'undefined') {
      renderCurrentPerformance(analyticsRange);
    }
  };

  // Older render layers attach their own period handlers. Capture the event first
  // and route it exclusively through the final renderer saved above.
  document.addEventListener('click', event => {
    const button = event.target.closest('#analytics [data-analytics-range]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    analyticsRange = button.dataset.analyticsRange;
    renderCurrentPerformance(analyticsRange);
  }, true);

  const analytics = document.getElementById('analytics');
  if (analytics) analytics.dataset.layout = 'current';
})();
