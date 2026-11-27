(() => {
  const tooltip = document.querySelector('.chart-tooltip');
  if (!tooltip) return;

  let activeChart = null;

  const closeTooltip = () => {
    tooltip.hidden = true;
    activeChart?.closest('.interactive-plot')?.classList.remove('touch-tooltip-active');
    activeChart = null;
  };

  const chartTooltip = (svg, clientX, clientY) => {
    const data = svg._chartData || (svg._chartData = JSON.parse(svg.dataset.chart));
    if (!data.labels.length) return;
    const box = svg.getBoundingClientRect();
    const viewWidth = svg.viewBox?.baseVal?.width || 920;
    const chartLeft = 55;
    const chartWidth = viewWidth - 100;
    const pointerX = (clientX - box.left) / Math.max(1, box.width) * viewWidth;
    const index = Math.max(0, Math.min(data.labels.length - 1, Math.round((pointerX - chartLeft) / chartWidth * (data.labels.length - 1))));
    const crosshairX = chartLeft + index * chartWidth / Math.max(1, data.labels.length - 1);
    const crosshair = svg.querySelector('.crosshair');
    if (crosshair) {
      crosshair.setAttribute('x1', crosshairX);
      crosshair.setAttribute('x2', crosshairX);
    }
    activeChart?.closest('.interactive-plot')?.classList.remove('touch-tooltip-active');
    activeChart = svg;
    svg.closest('.interactive-plot')?.classList.add('touch-tooltip-active');
    showTip({clientX, clientY}, `<strong>${esc(data.labels[index] ?? '')}</strong>${data.series.map((series, seriesIndex) => `<span><i style="background:${colors[seriesIndex % colors.length]}"></i>${esc(series.name)} <b>${esc(series.display[index] ?? '—')}</b></span>`).join('')}`);
  };

  const allocationTooltip = (donut, clientX, clientY) => {
    const rows = [...document.querySelectorAll('#legend .legend')];
    const shares = rows.map(row => parseFloat(row.querySelector('b')?.textContent) || 0);
    const box = donut.getBoundingClientRect();
    const angle = (Math.atan2(clientY - (box.top + box.height / 2), clientX - (box.left + box.width / 2)) * 180 / Math.PI + 450) % 360;
    const target = angle / 3.6;
    let total = 0;
    const index = shares.findIndex(value => (total += value) >= target);
    if (index < 0) return;
    activeChart?.closest('.interactive-plot')?.classList.remove('touch-tooltip-active');
    activeChart = null;
    showTip({clientX, clientY}, `<strong>${esc(rows[index].querySelector('span')?.textContent || 'Allocation')}</strong><span>Portfolio weight <b>${shares[index].toFixed(1)}%</b></span>`);
  };

  document.addEventListener('click', event => {
    if (!matchMedia('(hover: none), (pointer: coarse)').matches) return;
    const svg = event.target.closest('svg[data-chart]');
    if (svg) {
      chartTooltip(svg, event.clientX, event.clientY);
      return;
    }
    const donut = event.target.closest('#donut');
    if (donut) {
      allocationTooltip(donut, event.clientX, event.clientY);
      return;
    }
    closeTooltip();
  });

  document.addEventListener('scroll', closeTooltip, {capture: true, passive: true});
  window.addEventListener('resize', closeTooltip, {passive: true});
})();
