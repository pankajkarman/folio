document.querySelector('nav button[data-page="Analytics"]')?.addEventListener('click',()=>queueMicrotask(()=>{document.getElementById('title').textContent='Performance'}));
function technicalSvg(kind, values, dates, segmentStarts = []) {
  const x = index => 55 + index * 820 / Math.max(1, dates.length - 1);
  let start = 0;
  const windowStarts = values.map((value, index) => {
    if (segmentStarts[index] || !Number.isFinite(value)) start = index;
    return start;
  });
  const bounds = (series, padding = 1) => {
    const points = series.flat().filter(Number.isFinite);
    if (!points.length) return [0, padding];
    const lo = Math.min(...points), hi = Math.max(...points);
    return lo === hi ? [lo - padding, hi + padding] : [lo, hi];
  };
  const line = (series, y, color, width = 2, dash = '') => {
    const path = plotPath(series, x, y, segmentStarts);
    return `<path fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} vector-effect="non-scaling-stroke" d="${path}"/>`;
  };
  let label, min, max, series, decoration = '';
  if (kind === 'nav') {
    label = 'Performance index with Bollinger Bands';
    const mean = [], upper = [], lower = [];
    values.forEach((_, index) => {
      const window = values.slice(Math.max(windowStarts[index], index - 19), index + 1);
      const middle = window.length === 20 ? avg(window) : NaN;
      const spread = window.length === 20 ? 2 * sd(window) : NaN;
      mean.push(middle); upper.push(middle + spread); lower.push(middle - spread);
    });
    [min, max] = bounds([values, upper, lower]);
    series = [['Performance index', values, '#42d9ad', 2.2], ['20-observation average', mean, '#b1a3ed', 1.7],
      ['Upper band', upper, '#607e9c', 1], ['Lower band', lower, '#607e9c', 1]];
    const bands = new Map();
    upper.forEach((value, index) => {
      if (!Number.isFinite(value) || !Number.isFinite(lower[index])) return;
      const start = windowStarts[index];
      if (!bands.has(start)) bands.set(start, []);
      bands.get(start).push(index);
    });
    decoration = [...bands.values()].filter(band => band.length > 1).map(band => {
      const y = value => 15 + (max - value) * 190 / (max - min);
      const points = [...band.map(i => `${x(i)},${y(upper[i])}`), ...band.reverse().map(i => `${x(i)},${y(lower[i])}`)];
      return `<polygon points="${points.join(' ')}" fill="#607e9c" fill-opacity=".22"/>`;
    }).join('');
  } else if (kind === 'macd') {
    label = 'MACD';
    const fast = ema(values, 12, segmentStarts), slow = ema(values, 26, segmentStarts);
    const macd = fast.map((value, i) => value - slow[i]), signal = ema(macd, 9, segmentStarts);
    const histogram = macd.map((value, i) => value - signal[i]);
    [min, max] = bounds([macd, signal, histogram, [0]]);
    const y = value => 15 + (max - value) * 190 / (max - min);
    const width = Math.min(18, Math.max(1, 550 / Math.max(1, dates.length)));
    decoration = histogram.map((value, i) => !Number.isFinite(value) ? '' :
      `<rect x="${x(i) - width / 2}" y="${Math.min(y(value), y(0))}" width="${width}" height="${Math.max(1, Math.abs(y(value) - y(0)))}" fill="${value >= 0 ? '#42d9ad' : '#d76672'}" opacity=".72"/>`).join('');
    series = [['MACD', macd, '#65b9ff', 2], ['Signal', signal, '#edb85e', 1.8], ['Histogram', histogram, '#42d9ad', 0]];
  } else {
    label = 'RSI';
    min = 0; max = 100;
    const rsi = values.map((_, i) => {
      if (i - windowStarts[i] < 14) return NaN;
      const returns = values.slice(i - 13, i + 1).map((value, j) => value / values[i - 14 + j] - 1);
      if (!returns.every(Number.isFinite)) return NaN;
      const gain = avg(returns.map(value => Math.max(0, value)));
      const loss = avg(returns.map(value => Math.max(0, -value)));
      return loss ? 100 - 100 / (1 + gain / loss) : 100;
    });
    series = [['RSI', rsi, '#b1a3ed', 2], ['70', dates.map(() => 70), '#d76672', 1, '5 5'],
      ['30', dates.map(() => 30), '#42d9ad', 1, '5 5']];
  }
  const y = value => 15 + (max - value) * 190 / (max - min);
  const grid = Array.from({length: 5}, (_, index) => {
    const value = min + (max - min) * index / 4, yy = y(value);
    return `<path d="M55 ${yy}H875" stroke="#293f4c" vector-effect="non-scaling-stroke"/><text x="49" y="${yy + 4}" text-anchor="end" fill="#a8bac7" font-size="10">${num(value)}</text>`;
  }).join('');
  const payload = esc(JSON.stringify({labels: dates, series: series.map(([name, data]) => ({name, display: data.map(num)}))}));
  return `<svg data-chart="${payload}" viewBox="0 0 920 240" preserveAspectRatio="none" role="img" aria-label="${label}">
    ${grid}${decoration}${series.map(([, data, color, width, dash]) => width ? line(data, y, color, width, dash) : '').join('')}
    <line class="crosshair" x1="55" x2="55" y1="15" y2="205"/><rect class="chart-hit" x="55" y="15" width="820" height="190"/>
  </svg>`;
}
const finalPerformanceRender = renderAnalyticsExperience;
renderAnalyticsExperience = range => {
  finalPerformanceRender(range);
  const sections = [...document.querySelectorAll('#analytics .report-section')];
  const benchmark = sections.find(section => section.querySelector('h2')?.textContent === 'Benchmark comparison');
  const note = benchmark?.querySelector('.section-head p');
  if (note) note.textContent = 'Portfolio versus ^GSPC, indexed to 100 on matched dates.';
  const title = benchmark?.querySelector('.card h2');
  if (title) title.textContent = 'Growth of 100 · Portfolio versus ^GSPC';
};
function comparisonMetrics(values, dates, fundedPeriods) {
  const periods = fundedPeriods || values.slice(1).flatMap((value, index) => {
    const duration = Date.parse(dates[index + 1]) - Date.parse(dates[index]);
    const result = value / values[index] - 1;
    return duration > 0 && Number.isFinite(result) ? [{result, duration}] : [];
  });
  const year = 31557600000;
  const years = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / year;
  const wealth = periods.some(Boolean) && values[0] > 0 ? values.at(-1) / values[0] : NaN;
  const cagr = years > 0 && wealth >= 0 ? wealth ** (1 / years) - 1 : NaN;
  const {volatility, sharpe, sortino} = window.portfolioFlowTools.returnRiskMetrics(periods);
  let high = -Infinity, maxDrawdown = 0;
  const observed = values.filter(Number.isFinite);
  for (const value of observed) {
    high = Math.max(high, value);
    if (high > 0) maxDrawdown = Math.min(maxDrawdown, value / high - 1);
  }
  return [pct(cagr), pct(volatility), num(sharpe), num(sortino),
    pct(observed.length > 1 && high > 0 ? maxDrawdown : NaN),
    Number.isFinite(wealth) ? wealth.toFixed(2) + '×' : '—'];
}
function alignTechnicalCharts(terminal,dates){let svgs=[...terminal.querySelectorAll('.exact-terminal .plot-frame>svg')];svgs.forEach((svg,chartIndex)=>{let old=svg.querySelector('.shared-date-axis');old?.remove();let g=document.createElementNS('http://www.w3.org/2000/svg','g');g.setAttribute('class','shared-date-axis');g.setAttribute('fill','#a8bac7');g.setAttribute('font-size','10');let count=Math.min(6,dates.length);for(let j=0;j<count;j++){let i=Math.round(j*(dates.length-1)/Math.max(1,count-1)),t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('x',55+i*820/Math.max(1,dates.length-1));t.setAttribute('y',225);t.setAttribute('text-anchor',j===0?'start':j===count-1?'end':'middle');t.textContent=String(dates[i]||'').slice(0,10);g.append(t)}svg.append(g)});terminal.onpointermove=e=>{let svg=e.target.closest('.plot-frame>svg');if(!svg)return;let box=svg.getBoundingClientRect(),x=Math.max(55,Math.min(875,(e.clientX-box.left)/box.width*920));svgs.forEach(s=>{let line=s.querySelector('.crosshair');if(line){line.setAttribute('x1',x);line.setAttribute('x2',x);line.style.opacity='.7'}})};terminal.onpointerleave=()=>svgs.forEach(s=>{let line=s.querySelector('.crosshair');if(line)line.style.opacity=''})}
function relativeMetrics(a){const comparable=a.pv.slice(1).flatMap((value,index)=>{const p=value/a.pv[index]-1,b=a.bv[index+1]/a.bv[index]-1;return !a.commonSegmentStarts[index+1]&&Number.isFinite(p)&&Number.isFinite(b)?[[p,b]]:[]});let p=comparable.map(pair=>pair[0]),b=comparable.map(pair=>pair[1]);if(p.length<2)return [['Alpha','—'],['Beta','—'],['R²','—'],['Correlation','—'],['Upside capture','—'],['Downside capture','—']];let variance=sd(b)**2,beta=variance?cov(p,b)/variance:NaN,corr=sd(p)&&sd(b)?cov(p,b)/(sd(p)*sd(b)):NaN,alpha=(avg(p)-rf-beta*(avg(b)-rf))*252,capture=positive=>{let ix=b.map((x,i)=>(positive?x>0:x<0)?i:-1).filter(i=>i>=0),bp=avg(ix.map(i=>b[i])),pp=avg(ix.map(i=>p[i]));return bp?pp/bp:NaN};return [['Alpha',pct(alpha)],['Beta',num(beta)],['R²',num(corr*corr)],['Correlation',num(corr)],['Upside capture',pct(capture(true))],['Downside capture',pct(capture(false))]]}function removeOverviewRelativeMetrics(){let labels=new Set(['Alpha (annualized)','Beta','Correlation','R²','Upside capture (daily)','Downside capture (daily)']);document.querySelectorAll('#homeAnalytics table tbody tr').forEach(row=>{if(labels.has(row.cells[0]?.textContent.trim()))row.remove()})}const metricsPerformanceRender=renderAnalyticsExperience;renderAnalyticsExperience=range=>{metricsPerformanceRender(range);let a=analyticsModel(range),top=[...document.querySelectorAll('#analytics .report-section')].find(s=>s.querySelector('h2')?.textContent==='Performance'),base=top?.querySelector('.performance-cards');if(base){top.querySelector('.relative-metrics')?.remove();let metrics=relativeMetrics(a),row=document.createElement('div');row.className='performance-cards relative-metrics';row.setAttribute('aria-label','Benchmark-relative portfolio metrics');row.innerHTML=metrics.map(([label,value])=>`<article class="metric-card"><span>${label}</span><strong>${value}</strong><small>Portfolio versus ^GSPC · matched dates</small></article>`).join('');base.insertAdjacentElement('afterend',row)}};const metricsRefresh=refresh;refresh=()=>{metricsRefresh();removeOverviewRelativeMetrics()};removeOverviewRelativeMetrics();
const holdingsNav=document.querySelector('nav button[data-page="Holdings"]'),dividendNav=document.createElement('button');dividendNav.dataset.page='Dividends';dividendNav.innerHTML='◫ &nbsp; Dividends';holdingsNav?.after(dividendNav);const dividendSection=document.createElement('section');dividendSection.id='dividends';dividendSection.hidden=true;$('holdings').after(dividendSection);
function dividendRows() {
  return portfolioRecords().filter(record => /dividend/i.test(record.type));
}

const dividendSort = {key: 'date', direction: 'desc'};
const dividendColumns = [
  {key: 'date', label: 'Date', value: record => tableDateValue(record.date)},
  {key: 'broker', label: 'Broker', value: record => record.broker, text: true},
  {key: 'asset', label: 'Asset', value: record => record.symbol, text: true},
  {key: 'amount', label: 'Amount', value: record => tableNumber(record.amount)},
  {key: 'currency', label: 'Currency', value: record => record.currency, text: true}
];

function renderDividends() {
  const rows = dividendRows();
  const totals = new Map();
  for (const record of rows) {
    const key = String(record.date).slice(0, 4) + '|' + (record.currency || '—');
    const amount = n(record.amount);
    totals.set(key, (totals.get(key) || 0) + (Number.isFinite(amount) ? amount : 0));
  }
  dividendSection.innerHTML = `<div class="dividend-hero"><div><span class="eyebrow">Income ledger</span><h2>Reported dividends</h2><p>Dividend transactions retained in their reported currencies.</p></div><strong>${rows.length}</strong><span>payments</span></div>
    <div class="dividend-summary">${[...totals].map(([key, value]) => {
      const [year, currency] = key.split('|');
      return `<article><span>${year} · ${currency}</span><strong>${num(value)}</strong></article>`;
    }).join('') || '<p>No reported dividends found.</p>'}</div><div class="card dividend-ledger"></div>`;

  const ledger = dividendSection.querySelector('.dividend-ledger');
  const renderLedger = () => {
    const payments = sortTableRows(rows, dividendColumns, dividendSort);
    ledger.innerHTML = `<h2>Dividend history</h2>${table(dividendColumns.map(column => column.label),
      payments.map(record => [formatTransactionDate(record.date), record.broker, record.symbol, num(tableNumber(record.amount)), record.currency]))}`;
    const report = ledger.querySelector('table');
    bindTableSorting(report, dividendColumns, dividendSort, renderLedger);
    return report;
  };
  renderLedger();
}
function organizeOverview(){let cards=[...document.querySelectorAll('#homeAnalytics>.card')],divCard=cards.find(c=>c.querySelector('h2')?.textContent==='Reported dividends'),riskCard=cards.find(c=>c.querySelector('h2')?.textContent==='Performance & risk');divCard?.remove();let panel=$('performance').querySelector('.overview-risk-panel');if(!panel){panel=document.createElement('div');panel.className='overview-risk-panel';$('performance').append(panel)}if(riskCard){panel.innerHTML=`<div class="overview-risk-head"><div><span class="eyebrow">Risk summary</span><h2>Performance &amp; risk</h2></div><span class="badge">Portfolio vs ^GSPC</span></div>${riskCard.querySelector('.scroll')?.outerHTML||''}`;riskCard.remove()}removeOverviewRelativeMetrics()}function openDividends(){document.querySelector('nav .active')?.classList.remove('active');dividendNav.classList.add('active');$('title').textContent='Dividends';$('metrics').style.display='none';$('charts').style.display='none';for(let id of ['holdings','transactions','analytics','homeAnalytics','brokerImports'])$(id).hidden=true;dividendSection.hidden=false;window.scrollTo({top:0,behavior:'smooth'})}dividendNav.onclick=openDividends;document.querySelectorAll('nav button:not([data-page="Dividends"])').forEach(b=>b.addEventListener('click',()=>dividendSection.hidden=true));const organizedRefresh=refresh;refresh=()=>{organizedRefresh();organizeOverview()};const organizedPerformanceRender=renderAnalyticsExperience;renderAnalyticsExperience=range=>{organizedPerformanceRender(range);[...document.querySelectorAll('#analytics .report-section')].find(s=>s.querySelector('h2')?.textContent==='Calendar-year returns')?.remove()};organizeOverview();
const warningsNav=document.createElement('button');warningsNav.dataset.page='Warnings';warningsNav.innerHTML='! &nbsp; Warnings';dividendNav.after(warningsNav);const warningsSection=document.createElement('section');warningsSection.id='warnings';warningsSection.hidden=true;dividendSection.after(warningsSection);function removeCalendarReturns(){document.querySelectorAll('#analytics h2,#analytics h3').forEach(h=>{if(h.textContent.trim()==='Calendar-year returns'){let section=h.closest('.report-section');if(section)section.remove();else h.closest('.panel')?.remove()}})}function renderWarnings(){let z=reconstruct(portfolioRecords()),items=z.warnings.length?z.warnings:['No quantity reconciliation warnings.'];warningsSection.innerHTML=`<div class="warnings-hero"><div><span class="eyebrow">Data quality</span><h2>Reconciliation warnings</h2><p>Items that may affect position, cash, valuation, or performance accuracy.</p></div><strong>${z.warnings.length}</strong><span>active</span></div><div class="card warnings-list"><h2>Current warnings</h2><ul>${items.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div><div class="card warning-method"><h2>Calculation assumptions</h2><p>EUR base is assumed for statement FX. Latest broker snapshots take precedence. Trade-only quantities assume zero opening positions, execution prices may be stale, and reported NAV takes precedence over reconstructed totals.</p><p>Allocation includes reported cash and uses absolute exposure. Historical returns require complete NAV and cash-flow coverage; benchmark prices should be EUR-converted for a currency-matched comparison.</p></div>`}function cleanWarningCards(){document.querySelectorAll('#homeAnalytics .card,#analytics .card').forEach(card=>{if(card.querySelector('h2')?.textContent.trim()==='Reconciliation warnings')card.remove()});document.querySelectorAll('#homeAnalytics>.demo-note,#analytics>.demo-note').forEach(n=>n.remove())}function openWarnings(){document.querySelector('nav .active')?.classList.remove('active');warningsNav.classList.add('active');$('title').textContent='Warnings';$('metrics').style.display='none';$('charts').style.display='none';for(let id of ['holdings','transactions','analytics','homeAnalytics','brokerImports','dividends'])$(id).hidden=true;warningsSection.hidden=false;window.scrollTo({top:0,behavior:'smooth'})}warningsNav.onclick=openWarnings;document.querySelectorAll('nav button:not([data-page="Warnings"])').forEach(b=>b.addEventListener('click',()=>warningsSection.hidden=true));const warningRefresh=refresh;refresh=()=>{warningRefresh();cleanWarningCards();renderWarnings();removeCalendarReturns()};const warningPerformanceRender=renderAnalyticsExperience;renderAnalyticsExperience=range=>{warningPerformanceRender(range);removeCalendarReturns();cleanWarningCards()};cleanWarningCards();renderWarnings();removeCalendarReturns();
const holdingSort = {key: 'value', direction: 'desc'};
const holdingColumns = [
  {key: 'asset', label: 'Asset', value: holding => holding.asset, text: true},
  {key: 'accounts', label: 'Accounts', value: holding => holding.positions.length},
  {key: 'currency', label: 'Currency', value: holding => holding.currencies, text: true},
  {key: 'units', label: 'Units', value: holding => holding.units},
  {key: 'cost', label: 'Cost (EUR)', value: holding => holding.cost},
  {key: 'value', label: 'Value (EUR)', value: holding => holding.value},
  {key: 'details', label: 'Details', sortLabel: 'Details (valuation source)', value: holding => holding.sources, text: true}
];

function consolidateHoldings() {
  const tbody = $('rows');
  const report = tbody.closest('table');
  const groups = new Map();
  for (const row of tbody.rows) {
    if (row.cells.length < holdingColumns.length) continue;
    const [asset, account, currency, units, cost, value, priceSource] = Array.from(row.cells, cell => cell.textContent.trim());
    if (!groups.has(asset)) groups.set(asset, []);
    const positions = groups.get(asset);
    const position = {account, currency, units: tableNumber(units), cost: tableNumber(cost), value: tableNumber(value), priceSource};
    const existing = account === 'MFCentral · MF' && positions.find(item => item.account === account && item.currency === currency);
    if (existing) {
      existing.units += position.units;
      existing.cost += position.cost;
      existing.value += position.value;
      if (existing.priceSource !== priceSource) existing.priceSource = 'Multiple valuation sources';
    } else {
      positions.push(position);
    }
  }

  $('holdings').querySelector('h2').textContent = 'Open positions';
  report.tHead.innerHTML = `<tr>${holdingColumns.map(column => `<th>${column.label}</th>`).join('')}</tr>`;
  const total = (positions, key) => sum(positions.map(position => position[key]));
  const holdings = Array.from(groups, ([asset, positions]) => ({
    asset,
    positions,
    currencies: [...new Set(positions.map(position => position.currency))].join(', '),
    sources: [...new Set(positions.map(position => position.priceSource))].sort(tableTextOrder.compare).join(', '),
    units: total(positions, 'units'),
    cost: total(positions, 'cost'),
    value: total(positions, 'value')
  }));

  tbody.innerHTML = holdings.map(({asset, positions, currencies, units, cost, value}, index) => {
    const id = 'holding-' + index;
    const summary = `<tr class="holding-summary" tabindex="0" role="button" aria-expanded="false" data-holding="${id}"><td><span class="holding-chevron">⌄</span><strong>${esc(asset)}</strong></td><td>${positions.length}</td><td>${esc(currencies)}</td><td>${num(units)}</td><td>${euro(cost)}</td><td>${euro(value)}</td><td>View accounts</td></tr>`;
    const details = positions.map(position => `<tr class="holding-detail" data-parent="${id}" hidden><td><span class="account-branch">↳</span>${esc(position.account)}</td><td>Account position</td><td>${esc(position.currency)}</td><td>${num(position.units)}</td><td>${euro(position.cost)}</td><td>${euro(position.value)}</td><td>${esc(position.priceSource)}</td></tr>`).join('');
    return summary + details;
  }).join('') || `<tr><td colspan="${holdingColumns.length}">No open positions found.</td></tr>`;

  const blocks = [...tbody.querySelectorAll('.holding-summary')].map((row, index) => {
    const details = [...tbody.querySelectorAll(`[data-parent="${row.dataset.holding}"]`)];
    const toggle = () => {
      const open = row.getAttribute('aria-expanded') === 'true';
      row.setAttribute('aria-expanded', String(!open));
      row.querySelector('.holding-chevron').textContent = open ? '⌄' : '⌃';
      for (const detail of details) detail.hidden = open;
    };
    row.onclick = toggle;
    row.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    };
    return {...holdings[index], nodes: [row, ...details]};
  });
  const sortHoldings = () => {
    for (const block of sortTableRows(blocks, holdingColumns, holdingSort)) tbody.append(...block.nodes);
  };
  sortHoldings();
  bindTableSorting(report, holdingColumns, holdingSort, sortHoldings);
}
function moveHoldingsContent(){let cash=[...document.querySelectorAll('#homeAnalytics>.card')].find(c=>c.querySelector('h2')?.textContent.trim()==='Reported cash'),container=$('holdings').querySelector('.holdings-cash');if(!container){container=document.createElement('div');container.className='holdings-cash';$('holdings').append(container)}container.innerHTML='';if(cash){cash.classList.add('holdings-cash-card');container.append(cash)}consolidateHoldings()}const holdingsRefresh=refresh;refresh=()=>{holdingsRefresh();moveHoldingsContent()};document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>queueMicrotask(()=>{$('holdings').hidden=b.dataset.page!=='Holdings'})));moveHoldingsContent();$('holdings').hidden=true;
function renderCashBubbles(){let card=$('holdings').querySelector('.holdings-cash-card'),rows=card?[...card.querySelectorAll('tbody tr')].map(tr=>[...tr.cells].map(td=>td.textContent.trim())):[],old=$('holdings').querySelector('.cash-bubbles');old?.remove(),wrap=document.createElement('div');wrap.className='cash-bubbles';wrap.innerHTML=`<div class="cash-bubble-head"><div><span class="eyebrow">Liquidity</span><h3>Reported cash</h3></div><span>${rows.length} currencies</span></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">${rows.map(r=>`<article tabindex="0" style="min-height:110px;padding:17px 19px;border:1px solid #dfe7eb;border-radius:10px;background:#fff;color:#172b38;display:flex;flex-direction:column;justify-content:center"><span style="font-size:12px;font-weight:700;color:#617480;letter-spacing:.06em">${esc(r[0])}</span><strong style="margin:7px 0 5px;font-size:23px;font-variant-numeric:tabular-nums">${esc(r[1])}</strong><small style="font-size:11px;color:#617480">${esc(r[2])} equivalent</small></article>`).join('')||'<p>No reported cash balances.</p>'}</div>`;let scroll=$('holdings').querySelector(':scope>.scroll');scroll?.before(wrap);$('holdings').querySelector('.holdings-cash')?.remove()}const bubbleRefresh=refresh;refresh=()=>{bubbleRefresh();renderCashBubbles()};function sortAllocationByValue(){let legend=$('legend'),rows=[...legend.querySelectorAll('.legend')].map(row=>({row,share:parseFloat(row.querySelector('b')?.textContent)||0})).sort((a,b)=>b.share-a.share);if(!rows.length)return;rows.forEach(x=>legend.append(x.row));let end=0,stops=[];rows.forEach((x,i)=>{let color=colors[i%colors.length];x.row.style.setProperty('--allocation-color',color);x.row.querySelector('span').style.setProperty('color','');stops.push(`${color} ${end}% ${end+x.share}%`);end+=x.share});$('donut').style.background=`conic-gradient(${stops.join(',')})`}const allocationRefresh=refresh;refresh=()=>{allocationRefresh();sortAllocationByValue()};$('allocation').classList.add('allocation-expanded');let allocationSizing=document.createElement('style');allocationSizing.textContent='.allocation-expanded .donut{width:min(100%,320px);height:auto;aspect-ratio:1;margin:24px auto}.allocation-expanded .donut:after{width:68%;height:68%}.allocation-expanded #legend{max-width:340px;margin:0 auto}.allocation-expanded{display:flex;flex-direction:column}.allocation-expanded #legend{width:100%}.allocation-expanded .legend span:before{content:"";display:inline-block;width:9px;height:9px;margin-right:8px;border-radius:50%;background:var(--allocation-color)}';document.head.append(allocationSizing);renderCashBubbles();sortAllocationByValue();
initializeTransactionAndDividendFilters();
