const $=id=>document.getElementById(id), euro=n=>Number.isFinite(n)?n.toLocaleString('en-IE',{style:'currency',currency:'EUR'}):'—';
document.title='Folio Tracker';document.querySelector('.brand').textContent='Folio Tracker';
queueMicrotask(()=>queueMicrotask(()=>{function enforceOverviewLayout(){let root=$('homeAnalytics');root.querySelectorAll('.card').forEach(card=>{let heading=card.querySelector('h2,h3')?.textContent.trim();if(heading==='Reconciliation warnings')card.remove()});root.querySelectorAll('.demo-note').forEach(note=>note.remove());document.querySelectorAll('#homeAnalytics [data-warning],#homeAnalytics .warning-method,#homeAnalytics .warnings-list').forEach(node=>node.remove());$('metrics').classList.add('stable-overview-grid');$('charts').classList.add('stable-overview-charts')};let observer=new MutationObserver(enforceOverviewLayout);observer.observe($('homeAnalytics'),{childList:true,subtree:true});let overviewRefresh=refresh;refresh=()=>{overviewRefresh();enforceOverviewLayout()};enforceOverviewLayout();let style=document.createElement('style');style.textContent='.stable-overview-grid>.card{min-height:145px}.stable-overview-charts>#performance,.stable-overview-charts>#allocation{min-height:390px}.stable-overview-charts>#performance{align-self:stretch}.stable-overview-charts>#allocation{align-self:stretch}#homeAnalytics:empty{display:none}@media(max-width:1100px){.stable-overview-charts>#performance,.stable-overview-charts>#allocation{min-height:340px}}';document.head.append(style)}));
let portfolioAccount = 'all';
let portfolioRenderCache = null;
let demoPortfolio;

function usingDemoPortfolio() {
  return imported.length === 0;
}

function getDemoPortfolio() {
  if (!demoPortfolio) demoPortfolio = createDemoPortfolio();
  return demoPortfolio;
}

function portfolioLedger() {
  return usingDemoPortfolio() ? getDemoPortfolio().records : imported;
}

function portfolioPrices() {
  return usingDemoPortfolio() ? getDemoPortfolio().prices : uploadedPrices;
}

function portfolioRecords() {
  if (!portfolioRenderCache) return recordsForAccount(portfolioLedger(), portfolioAccount);
  const cache = portfolioRenderCache.accounts;
  if (!cache.has(portfolioAccount)) cache.set(portfolioAccount, recordsForAccount(portfolioLedger(), portfolioAccount));
  return cache.get(portfolioAccount);
}

function withPortfolioRender(callback) {
  if (portfolioRenderCache) return callback();
  portfolioRenderCache = {accounts: new Map(), models: new Map()};
  try { return callback(); }
  finally { portfolioRenderCache = null; }
}
queueMicrotask(()=>{let old=$('statementFile'),input=old.cloneNode(true);input.multiple=true;input.setAttribute('aria-describedby','multiFileHint');old.replaceWith(input);let hint=document.createElement('p');hint.id='multiFileHint';hint.className='muted';hint.textContent='Select one or more statements from the same broker. Files from different years are combined and deduplicated.';input.after(hint);input.onchange=async e=>{pending=[];$('previewRows').innerHTML='';$('commitImport').disabled=true;let files=[...e.target.files],broker=$('broker').value,skipped=0,summaries=[],hadXML=false;try{if(!files.length)return;for(let file of files){let result=await readStatementFile(file,broker);hadXML=hadXML||result.xml;skipped+=result.skipped;for(let r of result.out){r.sourceFile=file.name.slice(0,160);if(r.fields?.accountLabel){r.fields.statementSlot=String(r.fields.accountLabel)}pending.push(r)}summaries.push(`${file.name}: ${result.out.length} rows`)}pendingXML=hadXML;$('importStatus').textContent=`${files.length} files · ${pending.length} recognized rows · ${skipped} skipped. ${summaries.join(' · ')}`;$('previewRows').innerHTML=pending.slice(0,30).map(r=>'<tr>'+[r.broker,r.date,r.type,r.symbol,r.quantity,r.amount,r.currency,r.fee].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('');$('commitImport').disabled=!pending.length}catch(err){pending=[];$('importStatus').textContent='Unable to parse files: '+err.message}};$('commitImport').onclick=()=>{let seen=new Set(imported.map(r=>JSON.stringify({...r,sourceFile:undefined}))),added=0,duplicates=0;for(let r of pending){let key=JSON.stringify({...r,sourceFile:undefined});if(seen.has(key)){duplicates++;continue}imported.push(r);seen.add(key);added++}try{localStorage.setItem('folio-statements-v1',JSON.stringify(imported));$('importStatus').textContent=`${added} records added from the selected files; ${duplicates} duplicates skipped. Existing years were retained.`}catch{$('importStatus').textContent='Records combined in memory; browser storage is unavailable.'}pending=[];pendingXML=false;$('commitImport').disabled=true;$('previewRows').innerHTML='';input.value='';showImports();refresh()}});
queueMicrotask(()=>{let s=document.createElement('style');s.textContent='.transaction-controls .filter-buttons button{transition:background .15s,color .15s,border-color .15s,box-shadow .15s}.transaction-controls [data-asset-filter="all"]{border-color:#8da0aa;color:#405864}.transaction-controls [data-asset-filter="stocks"]{border-color:#8bb4d8;color:#245b88;background:#f1f7fc}.transaction-controls [data-asset-filter="etfs"]{border-color:#b4a0d2;color:#60458a;background:#f7f3fb}.transaction-controls [data-asset-filter="commodities"]{border-color:#d8b574;color:#835d16;background:#fcf8ed}.transaction-controls [data-asset-filter="bonds"]{border-color:#87bbae;color:#1d6a59;background:#eff8f5}.transaction-controls [data-asset-filter="forex"]{border-color:#d49a9f;color:#8a3941;background:#fcf2f3}.transaction-controls [data-asset-filter][aria-pressed="true"]{color:#fff!important;box-shadow:0 4px 11px #102a3826}.transaction-controls [data-asset-filter="all"][aria-pressed="true"]{background:#263f4c!important;border-color:#263f4c!important}.transaction-controls [data-asset-filter="stocks"][aria-pressed="true"]{background:#245b88!important;border-color:#245b88!important}.transaction-controls [data-asset-filter="etfs"][aria-pressed="true"]{background:#60458a!important;border-color:#60458a!important}.transaction-controls [data-asset-filter="commodities"][aria-pressed="true"]{background:#835d16!important;border-color:#835d16!important}.transaction-controls [data-asset-filter="bonds"][aria-pressed="true"]{background:#1d6a59!important;border-color:#1d6a59!important}.transaction-controls [data-asset-filter="forex"][aria-pressed="true"]{background:#8a3941!important;border-color:#8a3941!important}.transaction-controls .date-period-selector .filter-buttons button{border-color:#9fb0b8;color:#526873;background:#fff}.transaction-controls .date-period-selector .filter-buttons button[aria-pressed="true"]{background:#173b47!important;border-color:#173b47!important;color:#fff!important;box-shadow:0 4px 11px #173b4730}.transaction-controls .filter-buttons button:hover:not([aria-pressed="true"]){filter:brightness(.95)}';document.head.append(s)});
function initializeTransactionAndDividendFilters() {
  let transactionAssetFilter = 'all';
  let transactionPeriod = 'all';
  function transactionClass(r) {
    const cat = String(r.fields?.assetCategory || '').toUpperCase();
    const symbol = String(r.symbol || '').toUpperCase();
    const text = (symbol + ' ' + String(r.fields?.description || '')).toUpperCase();
    const etfs = new Set(['SPY','QQQ','IWM','DIA','GLD','SLV','TLT','IEF','EFA','EEM','VTI','VOO','VEA','VWO','BND','AGG','XLK','XLF','XLE','ARKK']);
    if (/BOND|BILL|NOTE/.test(cat + ' ' + text)) return 'bonds';
    if (/CASH|FX|FOREX/.test(cat) || /^[A-Z]{3}[./-]?[A-Z]{3}$/.test(symbol)) return 'forex';
    if (/FUT|CMDTY|COMMOD/.test(cat + ' ' + text)) return 'commodities';
    if (etfs.has(symbol) || /\bETF\b|EXCHANGE TRADED/.test(text)) return 'etfs';
    return 'stocks';
  }
  function periodCutoff(records, range) {
    if (range === 'all') return '';
    const end = records.map(r => day(r.date)).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort().at(-1);
    if (!end) return '';
    if (range === 'ytd') return end.slice(0, 4) + '-01-01';
    const date = new Date(end + 'T00:00:00Z');
    const [, amount, unit] = range.match(/^(\d+)([dwmy])$/);
    const count = Number(amount);
    if (unit === 'd') date.setUTCDate(date.getUTCDate() - count);
    if (unit === 'w') date.setUTCDate(date.getUTCDate() - count * 7);
    if (unit === 'm') date.setUTCMonth(date.getUTCMonth() - count);
    if (unit === 'y') date.setUTCFullYear(date.getUTCFullYear() - count);
    return date.toISOString().slice(0, 10);
  }
  transactionRecords = () => {
    const records = scopedTransactionRecords();
    const {start, end} = typeof transactionPeriod === 'string'
      ? {start: periodCutoff(records, transactionPeriod), end: ''} : transactionPeriod;
    return records.filter(record => {
      const date = day(record.date);
      return (transactionAssetFilter === 'all' || transactionClass(record) === transactionAssetFilter)
        && (!start || date >= start) && (!end || date <= end);
    });
  };
  const controls = document.createElement('div');
  controls.className = 'transaction-controls';
  const assetClasses = [['all','All'],['stocks','Stocks'],['etfs','ETFs'],['commodities','Commodities'],['bonds','Bonds'],['forex','Forex']];
  controls.innerHTML = `<div class="filter-group"><span>Asset class</span><div class="filter-buttons">${assetClasses.map(([key, label]) =>
    `<button type="button" data-asset-filter="${key}" aria-pressed="${key === 'all'}">${label}</button>`).join('')}</div></div>
    <div class="filter-group"><span>Time period</span></div>`;
  controls.lastElementChild.append(createPeriodSelector('transactionCustomDates', 'Transaction time period', 'filter-buttons', (selection, redraw = true) => {
    transactionPeriod = selection;
    if (redraw) renderTransactionBatch(true);
  }));
  $('transactions').querySelector('h2').after(controls);
  const assetButtons = controls.querySelectorAll('[data-asset-filter]');
  const setAssetFilter = value => {
    transactionAssetFilter = value;
    for (const button of assetButtons) button.setAttribute('aria-pressed', String(button.dataset.assetFilter === value));
  };
  for (const button of assetButtons) {
    button.onclick = () => {
      setAssetFilter(button.dataset.assetFilter);
      renderTransactionBatch(true);
    };
  }
  document.addEventListener('portfoliosourcechange', () => setAssetFilter('all'));
  let originalDividendRender=renderDividends;renderDividends=()=>{originalDividendRender();let rows=dividendRows(),totals=new Map();for(let r of rows){let c=r.currency||'—',v=n(r.amount);if(Number.isFinite(v))totals.set(c,(totals.get(c)||0)+v)}let summary=dividendSection.querySelector('.dividend-summary');if(summary)summary.innerHTML=[...totals].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).map(([currency,total])=>`<article><span>Total dividends · ${esc(currency)}</span><strong>${num(total)} ${esc(currency)}</strong><small>${rows.filter(r=>(r.currency||'—')===currency).length} payments</small></article>`).join('')||'<p>No reported dividends found.</p>'};renderDividends();renderTransactionBatch(true);let style=document.createElement('style');style.textContent='.transaction-controls{display:grid;gap:13px;margin:0 0 18px;padding:16px;border:1px solid #dfe7eb;border-radius:10px;background:#f7f9fa}.filter-group{display:grid;grid-template-columns:90px 1fr;align-items:center;gap:12px}.filter-group>span{font-size:11px;font-weight:700;color:#617480;text-transform:uppercase;letter-spacing:.08em}.filter-buttons{display:flex;gap:5px;overflow-x:auto;padding:2px}.filter-buttons button{flex:none;border:1px solid #cbd8de;border-radius:5px;background:#fff;color:#536b77;padding:7px 10px;font-size:11px;font-weight:650}.filter-buttons button[aria-pressed="true"]{border-color:#087c62;background:#087c62;color:#fff}.dividend-summary article small{display:block;margin-top:4px;font-size:11px;color:#71828c}@media(max-width:700px){.filter-group{grid-template-columns:1fr}.transaction-controls{padding:12px}}';document.head.append(style)}
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length, sd=a=>{let m=avg(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1))}, cov=(a,b)=>{let m=avg(a),n=avg(b);return a.reduce((s,x,i)=>s+(x-m)*(b[i]-n),0)/(a.length-1)}, compound=a=>a.reduce((s,x)=>s*(1+x),1)-1, pct=x=>Number.isFinite(x)?(100*x).toFixed(2)+'%':'—', num=x=>Number.isFinite(x)?x.toFixed(2):'—', rf=.02/252;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function formatTransactionDate(value){let raw=String(value??'').trim(),match=raw.match(/^(\d{4})-?(\d{2})-?(\d{2})(?:[;T ,]+(\d{2}):?(\d{2})(?::?(\d{2}))?)?/);if(!match)return raw||'—';let [,year,month,date,hour,minute,second]=match,stamp=new Date(Date.UTC(Number(year),Number(month)-1,Number(date)));if(Number.isNaN(+stamp))return raw;let dayLabel=stamp.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});if(hour===undefined)return dayLabel;let time=`${hour}:${minute||'00'}`;if(second&&second!=='00')time+=`:${second}`;return `${dayLabel} · ${time}`}
const card=(title,body)=>`<section class="card ac"><h2>${title}</h2>${body}</section>`, table=(heads,rows)=>`<p class="table-hint">Scroll horizontally to see all columns.</p><div class="scroll report-table" tabindex="0" role="region" aria-label="${esc(heads[0]||'Data')} table"><table><thead><tr>${heads.map(x=>`<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const colors=['#168663','#64748b','#d97706','#805ad5','#0284c7','#db2777'];function plot(title,series,labels,format=pct){let vals=series.flatMap(s=>s[1]).filter(Number.isFinite),lo=Math.min(...vals,0),hi=Math.max(...vals,0);if(hi===lo)hi=lo+1;let n=labels.length,ticks=Math.min(6,n), X=i=>55+i*820/Math.max(1,n-1),Y=v=>15+(hi-v)*190/(hi-lo),payload=esc(JSON.stringify({labels,series:series.map(s=>({name:s[0],values:s[1],display:s[1].map(format)}))}));return card(title,`<div class="plotlegend">${series.map((s,j)=>`<span><i style="background:${colors[j%colors.length]}"></i>${esc(s[0])}</span>`).join(' ')}</div><div class="interactive-plot"><svg data-chart="${payload}" viewBox="0 0 920 240" role="img" aria-label="Interactive ${esc(title)} chart">${Array.from({length:5},(_,i)=>{let v=lo+(hi-lo)*i/4;return `<path d="M55 ${Y(v)}H875" stroke="#e5e9e7"/><text x="49" y="${Y(v)+4}" text-anchor="end" font-size="10" fill="#66736d">${format(v)}</text>`}).join('')}${series.map((s,j)=>`<path fill="none" stroke="${colors[j%colors.length]}" stroke-width="2" vector-effect="non-scaling-stroke" d="${plotPath(s[1], X, Y, s[2])}"/>`).join('')}${n===1 ? series.map((s,j)=>Number.isFinite(s[1][0]) ? `<circle cx="${X(0)}" cy="${Y(s[1][0])}" r="3" fill="${colors[j%colors.length]}"/>` : '').join('') : ''}<line class="crosshair" x1="55" x2="55" y1="15" y2="205"/>${Array.from({length:ticks},(_,j)=>{let i=Math.round(j*(n-1)/Math.max(1,ticks-1));return `<text x="${X(i)}" y="225" text-anchor="middle" font-size="10" fill="#66736d">${String(labels[i]??'').slice(0,10)}</text>`}).join('')}<rect class="chart-hit" x="55" y="15" width="820" height="190"/></svg></div>`)}
function plotPath(values, x, y, segmentStarts = []) {
  let drawing = false;
  return values.map((value, index) => {
    if (!Number.isFinite(value)) { drawing = false; return ''; }
    const command = drawing && !segmentStarts[index] ? 'L' : 'M';
    drawing = true;
    return `${command}${x(index)} ${y(value)}`;
  }).join(' ');
}
const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
let imported = [];
try {
  imported = uniqueMfCentralTrades((JSON.parse(localStorage.getItem('folio-statements-v1')) || [])
    .filter(record => record.broker !== mfCentralBroker || (record.type !== 'Fee' &&
      (record.type !== 'OpenPosition' || !mfCentralSummaryRow(record.symbol))))
    .map(({raw, ...record}) => restoreMfCentralSwitch(record)));
} catch {}
function parseCSV(s){s=s.replace(/^\uFEFF/,'');let delim=s.split(/\r?\n/)[0].includes(';')?';':',',rows=[],row=[],v='',q=false;for(let i=0;i<s.length;i++){let c=s[i];if(c==='"'){if(q&&s[i+1]==='"'){v+='"';i++}else q=!q}else if(!q&&c===delim){row.push(v);v=''}else if(!q&&c==='\n'){row.push(v.replace(/\r$/,''));rows.push(row);row=[];v=''}else v+=c}if(v||row.length){row.push(v.replace(/\r$/,''));rows.push(row)}return rows}
const mfRateInput = $('mfImportRate');
if (mfInrPerEuro !== defaultMfInrPerEuro) mfRateInput.value = mfInrPerEuro;
function syncMfRateField() {
  const show = $('broker').value === mfCentralBroker;
  $('mfImportRateField').hidden = !show;
  $('mfImportRateNote').hidden = !show;
}
function saveMfRate() {
  const rate = mfRateInput.valueAsNumber;
  if (!mfRateInput.checkValidity() || !(rate > 0)) return false;
  mfInrPerEuro = rate;
  try { localStorage.setItem(mfRateStorageKey, String(rate)); } catch {}
  return true;
}
$('broker').addEventListener('change', syncMfRateField);
mfRateInput.addEventListener('change', () => {
  if (saveMfRate()) refresh();
  else mfRateInput.reportValidity();
});
syncMfRateField();
async function readStatementFile(file, broker) {
  if (file.size > 10 * 1024 * 1024) throw new Error(file.name + ' exceeds the 10 MB limit');
  if (/\.xlsx?$/i.test(file.name)) {
    const parse = broker === mfCentralBroker ? parseMfCentralWorkbook : broker === 'eToro' ? parseEtoroWorkbook : null;
    if (!parse) throw new Error('Select eToro or MFCentral for Excel account statements');
    if (broker === mfCentralBroker && !saveMfRate()) throw new Error('Enter a positive INR per €1 rate.');
    return {...await parse(await file.arrayBuffer()), xml: false};
  }
  if (broker === mfCentralBroker) throw new Error('Select the MFCentral CAS workbook in Excel (.xlsx or .xls).');
  const content = await file.text();
  const xml = /^\s*</.test(content) || /\.xml$/i.test(file.name);
  if (xml && broker !== 'IBKR') throw new Error('Select IBKR for Flex XML');
  return {...(xml ? parseFlexXML(content) : normalizeRows(parseCSV(content), broker)), xml};
}
function normalizeRows(rows,broker){if(broker==='Revolut')return normalizeRevolutRows(rows);let headers=[],out=[],skipped=0;for(let r of rows){let section=r[0],ib=r[1]==='Header'||r[1]==='Data';if(ib&&r[1]==='Header'){headers=r.slice(2);continue}if(!ib&&r.some(x=>['date','datetime','tradedate','transactiondate','dateandtime'].includes(norm(x)))){headers=r;continue}if(!headers.length)continue;if(ib&&r[1]!=='Data')continue;let vals=ib?r.slice(2):r;let obj=Object.fromEntries(headers.map((h,i)=>[norm(h),vals[i]??'']));let get=(...keys)=>keys.map(k=>obj[k]).find(x=>x!==undefined&&x!=='')||'';let date=get('date','datetime','tradedate','transactiondate','dateandtime','settledate','reportdate');let symbol=get('symbol','ticker','instrument','asset','details','description');let type=get('type','transactiontype','activitytype','buysell','action');if(ib){if(!/^(Trades|Dividends|Withholding Tax|Deposits & Withdrawals|Fees|Interest)$/i.test(section)){skipped++;continue}type=section==='Trades'?(type||(Number(get('quantity'))<0?'Sell':'Buy')):section}let amount=get('amount','proceeds','netcash','total','value','amountusd','amountinusd');let currency=get('currency','currencyprimary','currencyoftransaction')||(broker==='eToro'?'USD':'');let quantity=get('quantity','units','shares');if(!date||!type){skipped++;continue}out.push({broker,date,type,symbol,quantity,amount,currency,fee:get('commfee','ibcommission','commission','fee')})}return {out,skipped}}
function parseFlexXML(text){
if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(text))throw new Error('DTD and entity declarations are not allowed');
const doc=new DOMParser().parseFromString(text,'application/xml');
if(doc.querySelector('parsererror')||doc.documentElement.nodeName!=='FlexQueryResponse')throw new Error('Invalid Activity Flex XML');
const out=[];const accountMap=new Map();let skipped=0;const counts={}, rejected={};
const fields={Trade:['tradeDate','dateTime','symbol','currency','buySell','quantity','netCash','proceeds','ibCommission','ibCommissionCurrency','tradePrice','multiplier','fifoPnlRealized','openCloseIndicator','conid','isin','fxRateToBase','tradeID','transactionID','assetCategory','listingExchange','costBasis','levelOfDetail'],CashTransaction:['dateTime','date','reportDate','symbol','currency','type','description','amount','conid','fxRateToBase','transactionID','levelOfDetail'],OpenPosition:['reportDate','symbol','currency','position','quantity','markPrice','positionValue','costBasisMoney','costBasisPrice','fifoPnlUnrealized','multiplier','conid','isin','fxRateToBase','assetCategory','levelOfDetail'],CorporateAction:['dateTime','reportDate','symbol','currency','type','quantity','proceeds','conid','fxRateToBase'],TradeTransfer:['tradeDate','reportDate','accountId','brokerAccount','transactionType','direction','deliveredReceived','description','symbol','conid','currency','assetCategory','quantity','multiplier','tradePrice','closePrice','cost','costBasis','tradeMoney','netTradeMoney','netTradeMoneyInBase','fxRateToBase','tradeID','transactionID','levelOfDetail'],Transfer:['accountId','acctAlias','account','accountName','date','dateTime','reportDate','settleDate','type','direction','description','assetCategory','subCategory','symbol','currency','quantity','transferPrice','cost','positionAmount','positionAmountInBase','pnlAmount','pnlAmountInBase','cashTransfer','conid','isin','fxRateToBase','transactionID','levelOfDetail'],CashReportCurrency:['currency','fromDate','toDate','startingCash','endingCash','fxRateToBase'],ConversionRate:['reportDate','fromCurrency','toCurrency','rate'],ChangeInNAV:['fromDate','toDate','currency','startingValue','endingValue'],EquitySummaryByReportDateInBase:['reportDate','currency','total','cash','stock','totalLong','totalShort']};
const aliases={EquitySummaryInBase:'EquitySummaryByReportDateInBase',EquitySummaryByReportDateInBase:'EquitySummaryByReportDateInBase'};
const statements=[...doc.getElementsByTagNameNS('*','FlexStatement')];
const statementCurrency=new Map(statements.map(statement=>[statement,statement.getAttribute('currency')||
  [...statement.children].find(element=>element.localName==='AccountInformation')?.getAttribute('currency')||'']));
const statementIndex=new Map(statements.map((statement,index)=>[statement,index]));
const statementFor=element=>{let current=element.parentElement;while(current&&current.localName!=='FlexStatement')current=current.parentElement;return current};
const elements=[];for(const sourceTag of [...Object.keys(fields),'EquitySummaryInBase'])for(const element of doc.getElementsByTagNameNS('*',sourceTag))elements.push(element);
for(const el of elements){const tag=aliases[el.localName]||el.localName,keys=fields[tag];counts[tag]=(counts[tag]||0)+1;try{
const a={};for(const k of keys){let v=el.getAttribute(k)||'';if(v.length>(k==='description'?500:100))throw new Error('Unexpected field length');a[k]=v;}
if(tag==='Trade'&&a.levelOfDetail&&!/^(EXECUTION|EXECUTIONS)$/i.test(a.levelOfDetail)){skipped++;continue;}if(tag==='OpenPosition'&&a.levelOfDetail&&/LOT/i.test(a.levelOfDetail)){skipped++;continue;}
if(tag==='TradeTransfer'&&/LOT|ORDER/i.test(a.levelOfDetail)) {skipped++;continue;}
const st=statementFor(el);let date=a.dateTime||a.tradeDate||(tag==='CashTransaction'?a.reportDate:'')||a.date||a.reportDate||a.toDate||(['OpenPosition','CashReportCurrency'].includes(tag)?st?.getAttribute('toDate'):'')||'';
if(tag==='ChangeInNAV') {a.fromDate = a.fromDate || st?.getAttribute('fromDate') || '';a.toDate = a.toDate || st?.getAttribute('toDate') || '';date=a.toDate;}
const baseCurrency=statementCurrency.get(st);if(['Trade','OpenPosition','Transfer','TradeTransfer','CashTransaction'].includes(tag)&&/^[A-Z]{3}$/.test(baseCurrency||''))a.baseCurrency=baseCurrency;
if(!/^\d{4}(?:-?\d{2}){2}(?:[;T ,]\d{2}:?\d{2}:?\d{2})?$/.test(date)){skipped++;continue;}
if(a.symbol&&a.symbol.length>60){skipped++;continue;}
let currency=a.currency||a.fromCurrency||'';if(['EquitySummaryByReportDateInBase','ChangeInNAV'].includes(tag)&&!currency)currency=baseCurrency||'';if(tag==='CashReportCurrency'&&currency==='BASE_SUMMARY'){skipped++;continue;}if(!/^[A-Z]{3}$/.test(currency)){skipped++;continue;}
let type=tag==='Trade'?a.buySell:tag==='Transfer'?'Transfer':tag==='CashTransaction'||tag==='CorporateAction'?(a.type||tag):tag;
if(!/^[a-zA-Z0-9 /&()._-]{1,80}$/.test(type)){skipped++;continue;}
for(const k of ['quantity','position','netCash','proceeds','amount','ibCommission','tradePrice','markPrice','positionValue','costBasisMoney','costBasisPrice','transferPrice','cost','positionAmount','positionAmountInBase','pnlAmount','pnlAmountInBase','cashTransfer','fxRateToBase','startingCash','endingCash','rate','closePrice','multiplier','tradeMoney','netTradeMoney','netTradeMoneyInBase','costBasis','fifoPnlRealized','fifoPnlUnrealized','startingValue','endingValue'])if(a[k]&&!/^[+-]?\d+(?:\.\d+)?$/.test(a[k]))throw new Error('Invalid numeric field: '+k);
const raw=el.getAttribute('accountId')||st?.getAttribute('accountId')||('statement-'+(statementIndex.get(st)??0));if(['Transfer','TradeTransfer'].includes(tag)&&!a.accountId&&!raw.startsWith('statement-'))a.accountId=raw;if(!accountMap.has(raw))accountMap.set(raw,String(accountMap.size+1));a.statementSlot=accountMap.get(raw);a.accountLabel=raw.startsWith("statement-")?"Statement "+a.statementSlot:raw.slice(0,120);
if(tag==='ChangeInNAV') {
  const start = new Date(day(a.fromDate) + 'T00:00:00Z');
  const end = day(a.toDate);
  if(!Number.isFinite(+start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || day(a.fromDate)>end) {skipped++;continue;}
  start.setUTCDate(start.getUTCDate()-1);
  for(const [boundary,total] of [[start.toISOString().slice(0,10),a.startingValue],[end,a.endingValue]]) {
    if(!Number.isFinite(n(total)))continue;
    out.push({broker:'IBKR',date:boundary,type:'EquitySummaryByReportDateInBase',symbol:'',quantity:'',amount:'',currency,fee:'',
      fields:{accountLabel:a.accountLabel,statementSlot:a.statementSlot,total,periodBoundary:true}});
  }
  continue;
}
const symbol=tag==='Transfer'&&a.assetCategory==='CASH'?'Cash':a.symbol||a.toCurrency||'';const transferCash=n(a.cashTransfer);const amount=tag==='Transfer'?(Number.isFinite(transferCash)&&transferCash!==0?a.cashTransfer:a.positionAmount||a.positionAmountInBase||''):a.netCash||a.amount||a.proceeds||a.positionValue||a.endingCash||a.rate||'';
out.push({broker:'IBKR',date,type,symbol,quantity:a.quantity||a.position||'',amount,currency,fee:a.ibCommission||'',fields:a});
}catch(err){skipped++;rejected[tag]=(rejected[tag]||0)+1;}
}
// An explicitly empty positions section is an end-of-day snapshot too.
for (const statement of statements) {
  const section = [...statement.children].find(element => element.localName === 'OpenPositions');
  const date = statement.getAttribute('toDate') || '';
  const owner = statement.getAttribute('accountId');
  const currency = statement.getAttribute('currency') || '';
  if (!section || section.children.length || !owner || !/^\d{4}(?:-?\d{2}){2}$/.test(date)) continue;
  if (!accountMap.has(owner)) accountMap.set(owner, String(accountMap.size + 1));
  out.push({broker: 'IBKR', type: 'OpenPosition', date, currency, symbol: '', quantity: '', amount: '', fee: '',
    fields: {accountLabel: owner.slice(0, 120), statementSlot: accountMap.get(owner), emptySnapshot: true}});
}
return {out,skipped,counts,rejected};}

let pending=[],pendingXML=false;function showImports(){let rows=imported; $('importCount').textContent=rows.length+' saved transactions';$('importRows').innerHTML=rows.map(r=>'<tr>'+[r.broker,r.date,r.type,r.symbol,r.quantity,r.amount,r.currency,r.fee].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('');$('activity').textContent=rows.length?rows.length+' imported statement records. See Broker imports for details.':'No imported statements.'}
$('statementFile').onchange=async e=>{pending=[];$('previewRows').innerHTML='';$('commitImport').disabled=true;try{let file=e.target.files[0];if(!file)return;let result=await readStatementFile(file,$('broker').value);pending=result.out;pendingXML=result.xml;$('importStatus').textContent=pending.length+' recognized rows; '+result.skipped+' skipped. Review before saving (first 30 records displayed). Account labels from XML are retained locally for account reporting.'+(result.counts?' Sections found: '+Object.entries(result.counts).map(([k,v])=>k+': '+v).join(' · ')+'. Accepted: '+Object.entries(pending.reduce((a,r)=>{let k=r.type;a[k]=(a[k]||0)+1;return a},{})).map(([k,v])=>k+': '+v).join(' · '):'');$('previewRows').innerHTML=pending.slice(0,30).map(r=>'<tr>'+[r.broker,r.date,r.type,r.symbol,r.quantity,r.amount,r.currency,r.fee].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('');$('commitImport').disabled=!pending.length}catch(err){$('importStatus').textContent='Unable to parse file: '+err.message}};
$('commitImport').onclick=()=>{if(pendingXML){if(imported.some(r=>r.broker==='IBKR')&&!confirm('Replace existing IBKR records with this combined statement? Other broker records are retained.'))return;imported=imported.filter(r=>r.broker!=='IBKR');}let seen=new Set(imported.map(r=>JSON.stringify(r)));let added=0;for(let r of pending){let k=JSON.stringify(r);if(pendingXML||!seen.has(k)){imported.push(r);seen.add(k);added++}}try{localStorage.setItem('folio-statements-v1',JSON.stringify(imported));$('importStatus').textContent=added+' records saved; combined XML replaces prior IBKR records.'}catch{$('importStatus').textContent='Records loaded in memory; browser storage unavailable.'}pending=[];$('commitImport').disabled=true;$('previewRows').innerHTML='';showImports();refresh()};$('clearImports').onclick=()=>{if(confirm('Remove all locally imported statement records?')){imported=[];localStorage.removeItem('folio-statements-v1');showImports();refresh()}};document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>{$('brokerImports').hidden=b.dataset.page!=='Broker imports'}));const money=(v,c)=>Number.isFinite(v)?v.toLocaleString('en-IE',{maximumFractionDigits:2,minimumFractionDigits:2})+' '+c:'N/A';
function reconstruct(records) {
  const ledger = fullLedger(records);
  const scope = accountScopes.get(records)?.account;
  const cached = portfolioRenderCache?.inventory;
  let inventory = cached?.ledger === ledger ? cached.result : null;
  if (!inventory) {
    inventory = reconstructPositions(ledger, window.portfolioFlowTools?.positionTransfers(ledger) || [],
      window.portfolioFlowTools?.rateLookup(ledger));
    if (portfolioRenderCache) portfolioRenderCache.inventory = {ledger, result: inventory};
  }
  const positions = scope ? inventory.positions.filter(item => portfolioAccountKey(item.broker, item.account) === scope) : inventory.positions;
  const cash = new Map(), nav = new Map();
  for (const row of records) {
    const isCash = row.type === 'CashReportCurrency';
    if (!isCash && row.type !== 'EquitySummaryByReportDateInBase') continue;
    const map = isCash ? cash : nav;
    const key = JSON.stringify([row.broker, ledgerAccount(row), row.currency, isCash ? '' : day(row.date)]);
    const existing = map.get(key);
    if (!existing || (day(existing.date) <= day(row.date) && (!row.fields?.periodBoundary || existing.fields?.periodBoundary))) map.set(key, row);
  }
  const derivedCash = revolutCashBalances(records);
  const warnings = [...inventory.warnings];
  if (derivedCash.length) warnings.push('Revolut cash is estimated from imported transactions and assumes zero opening cash. Load the full transaction history for accurate balances.');
  return {...inventory, positions, warnings, cash: [...cash.values(), ...derivedCash], nav: [...nav.values()]};
}
let uploadedPrices = {};
try { uploadedPrices = JSON.parse(localStorage.getItem('folio-prices-v9')) || {}; } catch {}
const day=x=>String(x).slice(0,10).replace(/^(\d{4})(\d{2})(\d{2}).*$/,'$1-$2-$3'), n=x=>x===''||x==null?NaN:Number(x), sum=a=>a.reduce((s,x)=>s+x,0);
$('priceFile').onchange=async e=>{try{let f=e.target.files[0];if(!f)return;if(f.size>10485760)throw Error('File too large');let k=$('seriesKey').value.trim().toUpperCase();if(!/^[A-Z0-9.^:_-]{1,60}$/.test(k))throw Error('Invalid series name');let rows=parseCSV(await f.text()), h=rows.shift().map(norm), di=h.indexOf('date'), ci=h.indexOf('close');if(di<0||ci<0)throw Error('Date and Close required');let data={};for(let r of rows){let d=day(r[di]),v=n(r[ci]);if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&((k==='NAV'||k===revolutNavSeries)?Number.isFinite(v):v>0))data[d]=v;}if(!Object.keys(data).length)throw Error('No valid observations');uploadedPrices[k]=data;try{localStorage.setItem('folio-prices-v9',JSON.stringify(uploadedPrices))}catch{};$('priceStatus').textContent=k+': '+Object.keys(data).length+(usingDemoPortfolio()?' observations saved for when broker data is loaded':' observations loaded');refresh();return true}catch(e){$('priceStatus').textContent=e.message}};
function lookup(k,d){let a=portfolioPrices()[k]||{};return a[d]??NaN}function latest(k){let a=portfolioPrices()[k]||{},d=Object.keys(a).sort().at(-1);return [a[d],d]}
function dd(a){let v=1,h=1;return a.map(r=>{v*=1+r;h=Math.max(h,v);return v/h-1})}const cagr=a=>a.length?(1+compound(a))**(252/a.length)-1:NaN, sharpe=a=>a.length>1?(avg(a)-rf)/sd(a)*Math.sqrt(252):NaN, sortino=a=>a.length>1?(avg(a)-rf)/Math.sqrt(avg(a.map(x=>Math.min(0,x-rf)**2)))*Math.sqrt(252):NaN;
function stats(a){let d=dd(a),s=[...a].sort((a,b)=>a-b),q=s[Math.max(0,Math.ceil(s.length*.05)-1)];return [pct(cagr(a)),num(sharpe(a)),num(sortino(a)),pct(sd(a)*Math.sqrt(252)),pct(d.length?Math.min(...d):NaN),pct(d.at(-1)),pct(avg(d)),pct(-q),pct(-avg(s.filter(x=>x<=q))),num(cagr(a)/-Math.min(...d))]}
function accountLabel(broker, account) {
  if (broker === mfCentralBroker) return 'MF';
  if (broker === 'eToro' && ['Default', 'EToro'].includes(account)) return 'EToro';
  const row = portfolioLedger().find(r => r.broker === broker && ledgerAccount(r) === account);
  return row?.fields?.accountLabel || (account === 'Default' ? account : 'Account ' + account);
}
function valuationRates(records) {
  const rates = new Map([['EUR', 1]]);
  for (const row of records.slice().sort((a, b) => day(a.date).localeCompare(day(b.date)))) {
    if (n(row.fields?.fxRateToBase) > 0 && (!row.fields.baseCurrency || row.fields.baseCurrency === 'EUR')) rates.set(row.currency, n(row.fields.fxRateToBase));
    if (row.type === 'ConversionRate' && row.fields.toCurrency === 'EUR' && n(row.fields.rate) > 0)
      rates.set(row.fields.fromCurrency, n(row.fields.rate));
  }
  return rates;
}
function valuePosition(p, fx) {
  const [price, date] = latest(p.priceSeries || p.symbol.toUpperCase());
  const usePortfolioDetails = p.confirmed && p.mfPortfolioDetails && Number.isFinite(p.value);
  const useClose = !usePortfolioDetails && Number.isFinite(price) && (!p.date || date.replace(/-/g, '') >= p.date);
  const size = p.units * (p.multiplier || 1);
  const mark = useClose ? price : Number.isFinite(p.value) ? p.value / size : p.last;
  const rate = p.broker === mfCentralBroker && p.c === 'INR' ? mfEuroPerInr() : p.c === 'EUR' ? 1 : latest('FX:' + p.c)[0] ?? fx.get(p.c);
  const source = usePortfolioDetails ? 'CAS Portfolio Details' : useClose ? `${usingDemoPortfolio() ? 'Demo close' : 'Uploaded close'} ${date}` : p.confirmed ? 'Statement snapshot' : 'Latest available mark';
  const value = useClose ? mark * size : Number.isFinite(p.value) ? p.value : mark * size;
  const pnl = value - p.cost;
  const base = value * rate;
  if (p.broker === 'Revolut') return {...p, mark, base, basePnl: base - p.baseCost, source};
  const useReportedPnl = usePortfolioDetails && Number.isFinite(p.reportedPnl);
  return {...p, mark, base, baseCost: p.cost * rate,
    basePnl: (useReportedPnl || !Number.isFinite(pnl) ? p.reportedPnl : pnl) * rate, source, useReportedPnl};
}
const positionPnl = position => position.useReportedPnl ? position.basePnl : position.base - position.baseCost;
function accountNavSeries(reconstruction, records, estimateRevolut = false) {
  const cached = portfolioRenderCache?.nav;
  if (cached && cached.records === records && cached.estimateRevolut === estimateRevolut) return cached.values;
  const rateAt = window.portfolioFlowTools?.rateLookup(fullLedger(records));
  const includesRevolut = records.some(row => row.broker === 'Revolut');
  const prices = portfolioPrices();
  let values = reportedNavSeries(reconstruction.nav, rateAt);
  if (includesRevolut) {
    const useEstimate = estimateRevolut && !prices[revolutNavSeries] && rateAt;
    const revolutNav = prices[revolutNavSeries] || (useEstimate ? estimateRevolutNav(records, prices, rateAt) : {});
    values = records.every(row => row.broker === 'Revolut') ? revolutNav : Object.fromEntries(
      Object.entries(values).filter(([date]) => Number.isFinite(revolutNav[date]))
        .map(([date, total]) => [date, total + revolutNav[date]])
    );
    if (useEstimate && Object.keys(values).length) estimatedRevolutNav.add(values);
  }
  if (portfolioRenderCache) portfolioRenderCache.nav = {records, values, estimateRevolut};
  return values;
}
function refresh(){const prices=portfolioPrices();let records=portfolioRecords(), z=reconstruct(records), fx=valuationRates(fullLedger(records)), rows=z.positions.map(p=>valuePosition(p,fx));let valid=rows.filter(p=>Number.isFinite(p.base)),total=sum(valid.map(p=>p.base)),cost=rows.length&&rows.every(p=>Number.isFinite(p.baseCost))?sum(rows.map(p=>p.baseCost)):NaN;let cashRows=z.cash.filter(r=>r.currency&&r.currency.toUpperCase()!=='BASE_SUMMARY').map(r=>{let rate=r.currency==='EUR'?1:n(r.fields.fxRateToBase);if(!(rate>0))rate=latest('FX:'+r.currency)[0]??fx.get(r.currency);return {symbol:'Cash · '+r.currency,c:r.currency,base:n(r.fields.endingCash)*rate,raw:n(r.fields.endingCash),date:r.date,account:ledgerAccount(r),broker:r.broker};});let fundsOnly=records.length>0&&records.every(record=>record.broker===mfCentralBroker);let cashValid=cashRows.filter(r=>Number.isFinite(r.base)),cashTotal=sum(cashValid.map(r=>r.base)),cashComplete=(cashRows.length>0||fundsOnly)&&cashValid.length===cashRows.length;let accountNav=accountNavSeries(z,records),latestNavDate=Object.keys(accountNav).sort().at(-1),reportedNav=accountNav[latestNavDate];let partial=!cashComplete||valid.length!==rows.length;$('cashTotal').textContent=cashValid.length?(cashComplete?'':'Partial: ')+euro(cashTotal):'Not reported';$('total').textContent=Number.isFinite(reportedNav)?euro(reportedNav):valid.length||cashValid.length?(partial?'Partial: ':'')+euro(total+cashTotal):'No valuation';if(!cashComplete)z.warnings.push('Cash report missing or FX unavailable; calculated total may be incomplete.');if(cashRows.some(r=>r.base<0))z.warnings.push('Negative cash is deducted from NAV; allocation displays absolute exposure.');$('invested').textContent=rows.length?euro(cost):'—';let openPnl=valid.length===rows.length&&rows.length?sum(rows.map(positionPnl)):NaN;$('gain').textContent=euro(openPnl);$('percent').textContent=pct(cost?openPnl/cost:NaN);$('metrics').querySelector('.badge').textContent=Number.isFinite(reportedNav)?(usingDemoPortfolio()?'Demo NAV · ':'Reported NAV · ')+latestNavDate:z.cash.some(row=>row.fields.estimated)?'Securities + estimated cash':fundsOnly?'Mutual fund holdings; indicative':'Securities + reported cash; indicative';$('holdings').querySelector('thead').innerHTML='<tr><th>Asset</th><th>Account</th><th>Currency</th><th>Units</th><th>Cost (EUR)</th><th>Value (EUR)</th><th>Source</th></tr>';$('rows').innerHTML=rows.map(p=>'<tr>'+[p.symbol,p.broker+" · "+accountLabel(p.broker,p.account),p.c,num(p.units),euro(p.baseCost),euro(p.base),p.source].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('');$('openValue').textContent=valid.length===rows.length&&(rows.length||Number.isFinite(reportedNav))?euro(total):'—';$('openCount').textContent=rows.length+' open position rows';let groupedCash=new Map();for(const r of cashRows){let g=groupedCash.get(r.c)||{symbol:r.symbol,c:r.c,raw:0,base:0};g.raw+=r.raw;g.base+=r.base;groupedCash.set(r.c,g)}let consolidated=[...groupedCash.values()].filter(r=>!Number.isFinite(r.raw)||Math.abs(r.raw)>=.005);let allocationMap=new Map();for(const r of [...valid,...consolidated]){let g=allocationMap.get(r.symbol)||{symbol:r.symbol,base:0};g.base+=r.base;allocationMap.set(r.symbol,g)}let pos=[...allocationMap.values()].filter(p=>Number.isFinite(p.base)&&Math.abs(p.base)>=.005),t=sum(pos.map(p=>Math.abs(p.base))),end=0,stops=[];$('legend').innerHTML=pos.map((p,i)=>{let share=Math.abs(p.base)/t*100,col=colors[i%colors.length];stops.push(`${col} ${end}% ${end+share}%`);end+=share;return `<div class="legend"><span>${esc(p.symbol)}</span><b>${share.toFixed(1)}%</b></div>`}).join('');if(!rows.length)$('rows').innerHTML='<tr><td colspan="7">No open positions found.</td></tr>';if(!pos.length)$('legend').textContent='No valued securities or cash.';$('donut').style.background=stops.length?'conic-gradient('+stops.join(',')+')':'#e5e9e7';
  const nav = prices.NAV && portfolioAccount === 'all' ? prices.NAV : accountNav;
  const dates = Object.keys(nav).sort();
  const flowTools = window.portfolioFlowTools;
  const flowAnalysis = flowTools?.analyze(records);
  const flowMetrics = flowTools?.performanceForNav(dates, dates.map(date => nav[date]), flowAnalysis);
  const flows = flowAnalysis
    ? [...flowAnalysis.externalFlows, ...flowAnalysis.unresolvedDates.map(date => ({date, amount: NaN}))]
    : [];
  const p = [], b = [], aligned = [];
  for (let i = 1; i < dates.length; i++) {
    const result = flowMetrics?.fundedPeriods[i - 1]?.result;
    if (!Number.isFinite(result)) continue;
    p.push(result);
    const benchmarkReturn = lookup('^GSPC', dates[i]) / lookup('^GSPC', dates[i - 1]) - 1;
    if (Number.isFinite(benchmarkReturn)) {
      b.push(benchmarkReturn);
      aligned.push(result);
    }
  }
  const benchDates = Object.keys(prices['^GSPC'] || {}).sort();
  const bench = benchDates.slice(1).map((date, i) => lookup('^GSPC', date) / lookup('^GSPC', benchDates[i]) - 1);
  const labels = ['Annualized return','Sharpe ratio','Sortino ratio','Annualized volatility','Maximum drawdown','Current drawdown','Average drawdown','Daily VaR 95%','Daily CVaR 95%','Calmar ratio'];
  const ps = stats(p), bs = stats(b.length ? b : bench);
  const beta = cov(aligned, b) / sd(b) ** 2, corr = cov(aligned, b) / (sd(aligned) * sd(b));
  if (flowMetrics) {
    const risk = flowTools.returnRiskMetrics(flowMetrics.fundedPeriods);
    const drawdowns = flowTools.drawdownSeries(flowMetrics.performance, flowMetrics.segmentStarts);
    const observed = drawdowns.filter(Number.isFinite);
    ps[1] = num(risk.sharpe);
    ps[2] = num(risk.sortino);
    ps[3] = pct(risk.volatility);
    ps[4] = pct(observed.length > 1 ? Math.min(...observed) : NaN);
    ps[5] = pct(drawdowns.at(-1));
    ps[6] = pct(avg(observed));
  }
  const metrics = labels.map((label, i) => [label, ps[i], bs[i]]);
  metrics.push(['Alpha (annualized)',pct((avg(aligned)-rf-beta*(avg(b)-rf))*252),'—'],['Beta',num(beta),'—'],['Correlation',num(corr),'—'],['R²',num(corr*corr),'—']);
  for (const sign of [1, -1]) {
    const indices = b.map((value, i) => value * sign > 0 ? i : -1).filter(i => i >= 0);
    metrics.push([sign === 1 ? 'Upside capture (daily)' : 'Downside capture (daily)',
      pct(avg(indices.map(i => aligned[i])) / avg(indices.map(i => b[i]))), '—']);
  }
  const twr = flowMetrics && flowTools.lastMeasuredSpan(flowMetrics.performance, flowMetrics.segmentStarts, flowMetrics.fundedPeriods);
  const twrLabel = twr && (twr.start > 0 || twr.end < dates.length - 1)
    ? 'Cumulative TWR · ' + dates[twr.start] + ' to ' + dates[twr.end]
    : 'Cumulative TWR';
  const openingDate = dates[0], closingDate = dates.at(-1);
  const opening = nav[openingDate];
  const portfolioMwr = flowTools?.moneyWeighted(openingDate, opening, closingDate, nav[closingDate], flows);
  const benchmarkEnd = flowTools?.benchmarkWithFlows(openingDate, opening, closingDate, flows, prices['^GSPC']);
  const benchmarkMwr = flowTools?.moneyWeighted(openingDate, opening, closingDate, benchmarkEnd, flows);
  metrics.unshift(
    ['Absolute return (cumulative MWR)', pct(portfolioMwr?.cumulative), pct(benchmarkMwr?.cumulative)],
    [twrLabel, pct(twr?.cumulative), pct(b.length ? compound(b) : NaN)],
    ['XIRR (annualized MWR)', pct(portfolioMwr?.annualized), pct(benchmarkMwr?.annualized)]
  );
  let note=card('Reconciliation warnings' ,z.warnings.length?'<ul>'+z.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':'<p>No quantity reconciliation warnings.</p>')+'<p class="demo-note">Only imported observations. EUR base assumed for statement FX. Latest broker position snapshot takes precedence; absent symbols are treated as closed at that snapshot. Trade-only quantities assume zero opening positions; execution prices may be stale. Allocation includes cash and uses absolute exposure; negative cash reduces NAV. Reported NAV takes precedence and already includes cash. Cash balances are closing snapshots, not inferred from incomplete trade history. Account labels are stored locally; anonymize XML account IDs before import if desired. Cumulative MWR compounds XIRR from the first to the last dated capital event. Benchmark MWR invests the same opening capital and applies the same dated contributions and withdrawals at the latest available benchmark close. NAV returns assume end-of-day external flows and complete daily NAV/cash-flow coverage. Benchmark is price return; upload EUR-converted closes for currency-matched comparison. Annualization assumes daily sessions.</p>';let perf=dates.length?plot('Reported NAV',[['NAV',dates.map(d=>nav[d])]],dates,euro):'<p>Upload daily NAV CSV or include daily NAV in XML to calculate portfolio returns.</p>';$('performance').querySelector('svg').style.display='none';$('performance').querySelector('.muted').innerHTML=perf;let div={};for(let r of records.filter(r=>/dividend/i.test(r.type))){let k=day(r.date).slice(0,4)+' | '+r.symbol+' | '+r.currency;div[k]=(div[k]||0)+n(r.amount)}let info=card('Reported cash',table(['Currency','Closing cash','EUR equivalent'],consolidated.map(r=>[r.c,num(r.raw),euro(r.base)])))+card('Reported dividends',table(['Year / asset / currency','Amount'],Object.entries(div).map(([k,v])=>[k,num(v)])));let accounts=[...new Set([...rows,...cashRows].map(r=>portfolioAccountKey(r.broker,r.account)))];let accountInfo=card('Account-wise values',table(['Account','Open securities','Cost basis','Unrealized PnL','Cash','Total'],accounts.map(k=>{let rr=rows.filter(r=>portfolioAccountKey(r.broker,r.account)===k),cc=cashRows.filter(r=>portfolioAccountKey(r.broker,r.account)===k),v=sum(rr.map(r=>r.base)),c=sum(rr.map(r=>r.baseCost)),cash=cc.length?sum(cc.map(r=>r.base)):k==='MFCentral|MF'?0:NaN;let [broker,slot]=k.split('|');return {total:v+cash,cells:[broker+' · '+accountLabel(broker,slot),euro(v),euro(c),euro(sum(rr.map(positionPnl))),euro(cash),euro(v+cash)]}}).sort((a,b)=>(Number.isFinite(b.total)?b.total:-Infinity)-(Number.isFinite(a.total)?a.total:-Infinity)).map(r=>r.cells)));let m=card('Performance & risk',table(['Metric','Portfolio',b.length?'^GSPC matched dates':'^GSPC uploaded history'],metrics));const cashFlowMonths = flowAnalysis ? flowTools.monthlyNetCashFlows(records, flowAnalysis) : [];
  $('homeAnalytics').innerHTML = info + accountInfo + m + note + overviewCashFlowHeatmap(cashFlowMonths);
}
const chartTip=document.createElement('div');chartTip.className='chart-tooltip';chartTip.setAttribute('role','status');document.body.append(chartTip);function showTip(e,html){chartTip.innerHTML=html;chartTip.hidden=false;let x=Math.min(e.clientX+14,innerWidth-chartTip.offsetWidth-12),y=Math.max(12,e.clientY-chartTip.offsetHeight-14);chartTip.style.transform=`translate(${x}px,${y}px)`}document.addEventListener('pointermove',e=>{let svg=e.target.closest('svg[data-chart]');if(svg){let data=svg._chartData||(svg._chartData=JSON.parse(svg.dataset.chart)),box=svg.getBoundingClientRect(),x=(e.clientX-box.left)/box.width*920,i=Math.max(0,Math.min(data.labels.length-1,Math.round((x-55)/820*(data.labels.length-1)))),cx=55+i*820/Math.max(1,data.labels.length-1);svg.querySelector('.crosshair').setAttribute('x1',cx);svg.querySelector('.crosshair').setAttribute('x2',cx);showTip(e,`<strong>${esc(data.labels[i]??'')}</strong>${data.series.map((s,j)=>`<span><i style="background:${colors[j%colors.length]}"></i>${esc(s.name)} <b>${esc(s.display[i]??'—')}</b></span>`).join('')}`);return}let donut=e.target.closest('#donut');if(donut){let rows=[...$('legend').querySelectorAll('.legend')],shares=rows.map(r=>parseFloat(r.querySelector('b')?.textContent)||0),r=donut.getBoundingClientRect(),a=(Math.atan2(e.clientY-(r.top+r.height/2),e.clientX-(r.left+r.width/2))*180/Math.PI+450)%360,p=a/3.6,total=0,i=shares.findIndex(v=>(total+=v)>=p);if(i>=0)showTip(e,`<strong>${esc(rows[i].querySelector('span')?.textContent||'Allocation')}</strong><span>Portfolio weight <b>${shares[i].toFixed(1)}%</b></span>`);return}chartTip.hidden=true});document.addEventListener('pointerleave',()=>chartTip.hidden=true,true);const tableObserver=new MutationObserver(()=>document.querySelectorAll('.scroll').forEach(el=>{if(!el.hasAttribute('tabindex')){el.tabIndex=0;el.setAttribute('role','region');el.setAttribute('aria-label','Scrollable data table')}}));tableObserver.observe(document.querySelector('main'),{childList:true,subtree:true});const metricTips=['Latest reported NAV when available; otherwise valued securities plus reported cash.','Combined value of open positions with usable prices.','Acquisition cost of reconstructed positions, converted to euros when FX is available.','Market value minus cost basis; excludes realized gains and incomplete valuations.','Latest reported closing cash across imported accounts, converted to euros.'];document.querySelectorAll('#metrics .card').forEach((el,i)=>{el.dataset.tip=metricTips[i];el.tabIndex=0});document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{document.querySelector('nav .active')?.classList.remove('active');b.classList.add('active');let p=b.dataset.page;$('title').textContent=p==='Overview'?'Portfolio overview':p;$('metrics').style.display=p==='Overview'?'grid':'none';$('charts').style.display=p==='Overview'?'grid':'none';for(let [id,show] of Object.entries({holdings:['Overview','Holdings'].includes(p),transactions:p==='Transactions',analytics:p==='Analytics',homeAnalytics:p==='Overview',brokerImports:p==='Broker imports'}))$(id).hidden=!show;window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})});showImports();refresh();
let analyticsRange='all';
const analyticsPeriods = createPeriodSelector('analyticsCustomDates', 'Time period', 'periods',
  (range, redraw = true) => {
    analyticsRange = range;
    if (redraw) renderAnalyticsExperience(range);
  });
function performanceCutoff(end, range) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end || '') || range === 'all') return '';
  if (range === 'ytd') return end.slice(0, 4) + '-01-01';
  const date = new Date(end + 'T00:00:00Z');
  const count = parseInt(range, 10);
  if (!Number.isFinite(+date) || !Number.isFinite(count)) return '';
  if (range === '1d' || range === '1w') date.setUTCDate(date.getUTCDate() - (range === '1d' ? 1 : 7));
  else {
    const dayOfMonth = date.getUTCDate();
    date.setUTCDate(1);
    if (range.endsWith('m')) date.setUTCMonth(date.getUTCMonth() - count);
    else date.setUTCFullYear(date.getUTCFullYear() - count);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(dayOfMonth, lastDay));
  }
  return date.toISOString().slice(0, 10);
}
function performanceDateBounds(end, range) {
  return typeof range === 'string' ? {start: performanceCutoff(end, range), end} : range;
}
function anchorEstimatedNav(nav, dates, cutoff) {
  if (!cutoff || Object.prototype.hasOwnProperty.call(nav, cutoff) || !estimatedRevolutNav.has(nav)) return nav;
  const prior = dates[dates.findIndex(date => date > cutoff) - 1];
  if (!Number.isFinite(nav[prior])) return nav;
  // The estimate uses the last known marks until a price or transaction changes them.
  const anchored = {...nav, [cutoff]: nav[prior]};
  estimatedRevolutNav.add(anchored);
  return anchored;
}
function analyticsModel(range='all'){const prices=portfolioPrices();let records=portfolioRecords(), z=reconstruct(records),nav=accountNavSeries(z,records,true);if(prices.NAV&&portfolioAccount==='all')nav=prices.NAV;let allDates=Object.keys(nav).sort(),{start,end}=performanceDateBounds(allDates.at(-1),range);nav=anchorEstimatedNav(nav,allDates,start);let dates=Object.keys(nav).filter(d=>d>=start&&d<=end).sort(),portfolio=dates.map(d=>nav[d]),benchMap=prices['^GSPC']||{},common=dates.filter(d=>Number.isFinite(benchMap[d])),pv=common.map(d=>nav[d]),bv=common.map(d=>benchMap[d]),growth=a=>a.length?a.map(v=>v/a[0]*100):[],returns=a=>a.slice(1).map((v,i)=>v/a[i]-1),pr=returns(portfolio),br=returns(bv),rd=dates.slice(1),ddSeries=a=>{let h=-Infinity;return a.map(v=>{h=Math.max(h,v);return v/h-1})},metric=a=>{let r=returns(a),draw=ddSeries(a),years=a.length>1?(Date.parse(dates.at(-1))-Date.parse(dates[0]))/31557600000:0,cagr=years>0?(a.at(-1)/a[0])**(1/years)-1:NaN;return [pct(cagr),pct(r.length>1?sd(r)*Math.sqrt(252):NaN),num(r.length>1?(avg(r)-rf)/sd(r)*Math.sqrt(252):NaN),pct(draw.length?Math.min(...draw):NaN),pct(a.length?a.at(-1)/a[0]-1:NaN)]};return {accountScope:accountScopes.get(records)?.account,nav,dates,portfolio,common,pv,bv,pr,br,rd,growth,ddSeries,metric}}
function returnClass(v){return !Number.isFinite(v)?'':v>.02?'ret pos strong':v>0?'ret pos':v<-.02?'ret neg strong':'ret neg'}
function returnTable(dates,returns){let years=[...new Set(dates.slice(1).map(d=>d.slice(0,4)))],months=Array.from({length:12},(_,m)=>{let vals=years.map(y=>{let a=returns.filter((_,i)=>dates[i+1]?.startsWith(y+'-'+String(m+1).padStart(2,'0')));return a.length?compound(a):NaN});return [new Date(2020,m,1).toLocaleString('en',{month:'short'}),...vals]});return `<p class="table-hint">Scroll horizontally to see every year.</p><div class="scroll report-table" tabindex="0"><table class="heatmap"><thead><tr><th>Month</th>${years.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>${months.map(row=>`<tr><th>${row[0]}</th>${row.slice(1).map(v=>`<td class="${returnClass(v)}">${pct(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`}
function drawdownEpisodes(values, dates, segmentStarts = []) {
  const episodes = [];
  let peak = -1, trough = -1;
  const finish = (index, recovery) => {
    if (trough !== -1) episodes.push([dates[peak], dates[trough], recovery, values[trough] / values[peak] - 1, dates[index]]);
    trough = -1;
  };
  values.forEach((value, index) => {
    if (segmentStarts[index] || !Number.isFinite(value)) {
      finish(index - 1, 'Interrupted');
      peak = -1;
    }
    if (!Number.isFinite(value)) return;
    if (peak === -1 || value >= values[peak]) {
      finish(index, dates[index]);
      peak = index;
    } else if (trough === -1 || value < values[trough]) {
      trough = index;
    }
  });
  finish(dates.length - 1, 'Unrecovered');
  return episodes.sort((a,b) => a[3] - b[3]).slice(0, 10);
}
function renderAnalyticsExperience(range=analyticsRange){analyticsRange=range;let a=analyticsModel(range),pm=a.metric(a.portfolio),bm=a.metric(a.bv),controls='<div id="analyticsPeriodSlot"></div>',metricNames=['Total return','Annualized return','Annualized volatility','Sharpe ratio','Maximum drawdown'],orderedPortfolioMetrics=[pm[4],...pm.slice(0,4)];let cards=`<div class="performance-cards">${metricNames.map((x,i)=>`<article class="metric-card"><span>${x}</span><strong class="${String(orderedPortfolioMetrics[i]).startsWith('-')?'negative':i===0||i===1?'positive':''}">${orderedPortfolioMetrics[i]}</strong><small>Portfolio · selected period</small></article>`).join('')}</div>`;if(!a.dates.length){$('analytics').innerHTML=`<section class="report-section"><div class="section-head"><h2>Performance</h2>${controls}</div>${cards}<div class="card"><p>${Object.keys(a.nav).length ? 'No NAV observations in the selected period.' : 'Portfolio-wide returns require dated valuations in euros.'}</p></div></section>`;bindPortfolioPeriod();return}let growth=a.common.length>1?plot('Portfolio growth against ^GSPC',[['Portfolio',a.growth(a.pv),a.commonSegmentStarts],['^GSPC',a.growth(a.bv)]],a.common,x=>num(x)):'<div class="card"><p>Upload ^GSPC prices with dates matching portfolio NAV to enable benchmark charts.</p></div>',strategy=table(['Metric','Portfolio','^GSPC'],metricNames.map((x,i)=>[x,orderedPortfolioMetrics[i],bm[i]])),years=[...new Set(a.rd.map(d=>d.slice(0,4)))],calendar=table(['Calendar year','Portfolio','^GSPC'],years.map(y=>{let p=a.pr.filter((_,i)=>a.rd[i]?.startsWith(y)),b=a.br.filter((_,i)=>a.common[i+1]?.startsWith(y));return [y,p.length?pct(compound(p)):'—',b.length?pct(compound(b)):'—']})),draw=portfolioDrawdownChart(a);$('analytics').innerHTML=`<section class="report-section"><div class="section-head"><div><span class="eyebrow">Analytics report</span><h2>Performance</h2><p>Portfolio results for the selected observation window.</p></div>${controls}</div>${cards}</section><section class="report-section"><div class="section-head"><div><h2>Benchmark comparison</h2><p>Portfolio and ^GSPC use the same selected period and matched dates.</p></div></div>${growth}</section><section class="report-section"><div class="section-head"><div><h2>Strategy comparison</h2><p>Risk and return measures for portfolio versus benchmark.</p></div></div><div class="card report-panel">${strategy}</div></section><section class="report-section terminal-section"><div class="section-head"><div><span class="eyebrow">Portfolio terminal</span><h2>Portfolio chart</h2><p>Reported NAV across the selected period.</p></div></div></section><section class="report-section"><div class="section-head"><div><h2>Monthly returns</h2><p>Color intensity indicates return magnitude.</p></div></div><div class="card report-panel">${returnTable(a.dates,a.pr)}</div></section><section class="report-section"><div class="section-head"><div><h2>Calendar-year returns</h2><p>Compounded observed returns by calendar year.</p></div></div><div class="card report-panel">${calendar}</div></section><section class="report-section"><div class="section-head"><div><h2>Drawdowns</h2><p>Portfolio drawdown uses time-weighted returns adjusted for transfers and other cash flows.</p></div></div>${draw}</section><section class="report-section"><div class="section-head"><div><h2>Worst drawdowns</h2><p>Largest peak-to-trough declines in transfer-adjusted time-weighted returns.</p></div></div><div class="card report-panel"></div></section>`;bindPortfolioPeriod();document.querySelectorAll('#analytics td').forEach(td=>{let v=parseFloat(td.textContent);if(!td.textContent.includes('%')||!Number.isFinite(v))return;let state=v>0?'positive-cell':v<0?'negative-cell':null;if(state)td.classList.add(state)})}
function bindPortfolioPeriod() {
  $('analyticsPeriodSlot').replaceWith(analyticsPeriods);
}
function portfolioDrawdownChart(model) {
  if (model.dates.length < 2) return '<div class="card"><p>Drawdown needs at least two dated NAV observations.</p></div>';
  const portfolio = model.ddSeries(model.performance);
  const series = [['Portfolio (TWR)', portfolio, model.segmentStarts]];
  if (model.common.length > 1) {
    const values = model.ddSeries(model.bv);
    const benchmark = new Map(model.common.map((date, i) => [date, values[i]]));
    series.push(['^GSPC', model.dates.map(date => benchmark.get(date) ?? NaN)]);
  }
  return plot('Portfolio drawdown', series, model.dates, pct);
}
function maxPortfolioDrawdown(model) {
  if (!model.fundedPeriods.some(Boolean)) return pct(NaN);
  const measured = model.ddSeries(model.performance).filter(Number.isFinite);
  return pct(measured.length > 1 ? Math.min(...measured) : NaN);
}
const periodRender=renderAnalyticsExperience;function ema(values,span,segmentStarts=[]){let k=2/(span+1),out=[],last=values[0];values.forEach((v,i)=>{last=!segmentStarts[i]&&Number.isFinite(last)?v*k+last*(1-k):v;out.push(last)});return out}
function calendarHistogram(a){let years=[...new Set(a.rd.map(d=>d.slice(0,4)))],rows=years.map(y=>{let p=a.pr.filter((_,i)=>a.rd[i]?.startsWith(y)),b=a.br.filter((_,i)=>a.common[i+1]?.startsWith(y));return {y,p:p.length?compound(p):NaN,b:b.length?compound(b):NaN}}),max=Math.max(.01,...rows.flatMap(r=>[Math.abs(r.p||0),Math.abs(r.b||0)]));return `<div class="hist-legend"><span><i class="portfolio-swatch"></i>Portfolio</span><span><i class="benchmark-swatch"></i>^GSPC</span></div><div class="year-histogram" role="img" aria-label="Calendar-year return histogram">${rows.map(r=>`<div class="year-group"><div class="bars"><i class="hist-bar portfolio ${r.p<0?'down':''}" style="--h:${Math.abs(r.p||0)/max*100}%" title="Portfolio ${r.y}: ${pct(r.p)}"></i><i class="hist-bar benchmark ${r.b<0?'down':''}" style="--h:${Math.abs(r.b||0)/max*100}%" title="^GSPC ${r.y}: ${pct(r.b)}"></i></div><strong>${r.y}</strong><span class="${returnClass(r.p)}">${pct(r.p)}</span><span class="${returnClass(r.b)}">${pct(r.b)}</span></div>`).join('')}</div>`}
renderAnalyticsExperience=range=>{periodRender(range);let a=analyticsModel(range),sections=[...document.querySelectorAll('#analytics .report-section')],find=t=>sections.find(s=>s.querySelector('h2')?.textContent===t),monthly=find('Monthly returns'),calendar=find('Calendar-year returns');if(monthly){let panel=monthly.querySelector('.report-panel');if(panel)panel.classList.add('monthly-panel')}if(calendar){let panel=calendar.querySelector('.report-panel');if(panel)panel.innerHTML=calendarHistogram(a)}};
const enhancedAnalyticsRender=renderAnalyticsExperience;function reportDate(x){if(x==='Unrecovered'||x==='Ongoing')return 'Ongoing';let d=new Date(x+'T00:00:00Z');return Number.isNaN(+d)?x:d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'})}
function heatColor(value, limit = .10) {
  if (!Number.isFinite(value)) return 'background:#f1f3f5;color:#98a2ad';
  const intensity = Math.min(1, Math.abs(value) / limit);
  const target = value >= 0 ? [51, 150, 127] : [190, 55, 70];
  const rgb = target.map(channel => Math.round(255 + (channel - 255) * intensity));
  return `background:rgb(${rgb.join(',')});color:${intensity > .62 ? '#fff' : '#243441'}`;
}
function monthlyHeatmap(label, className, rows, renderCells) {
  const headers = Array.from({length: 12}, (_, index) =>
    new Date(2020, index, 1).toLocaleString('en', {month: 'short'}));
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${label}">
    <table class="heatmap exact-heatmap ${className}">
      <thead><tr><th scope="col">Year</th>${headers.map(month => `<th scope="col">${month}</th>`).join('')}<th scope="col">Year*</th></tr></thead>
      <tbody>${rows.map(row => `<tr><th scope="row">${row.year}</th>${renderCells(row)}</tr>`).join('')}</tbody>
    </table>
  </div>`;
}
function monthlyEuroHeatmap(label, className, rows) {
  const colorLimit = amounts => amounts.reduce((limit, amount) =>
    Number.isFinite(amount) ? Math.max(limit, Math.abs(amount)) : limit, .01);
  const monthLimit = colorLimit(rows.flatMap(row => row.amounts));
  const yearLimit = colorLimit(rows.map(row => row.yearTotal));
  const cell = (amount, limit) => {
    const displayedAmount = Math.abs(amount) < .005 ? 0 : amount;
    return `<td style="${heatColor(displayedAmount, limit)}">${euro(displayedAmount)}</td>`;
  };
  return monthlyHeatmap(label, className, rows, row => row.amounts.map(amount => cell(amount, monthLimit)).join('') + cell(row.yearTotal, yearLimit));
}
function overviewCashFlowHeatmap(rows) {
  return `<section class="card exact-panel" id="monthlyNetCashFlow" aria-labelledby="monthlyNetCashFlowTitle">
    <header class="panel-head"><h2 id="monthlyNetCashFlowTitle" class="monthly-euro-title">Monthly net cash flow (EUR)</h2>
      <p>Deposits and incoming transfers minus withdrawals and outgoing transfers for the selected accounts. Transfers between selected accounts cancel across their posting dates.</p>
    </header>
    ${rows.length ? `${monthlyEuroHeatmap('Monthly net cash flow in euros', 'monthly-cash-flow-table', rows)}
      <p class="unit-note">*Year totals cover imported activity. Dashes indicate months without records or with incomplete transfer values.</p>`
      : '<p class="unit-note">No dated records for the selected account.</p>'}
  </section>`;
}
function exactMonthlyReturns(model, method = '') {
  const byMonth = new Map();
  const years = new Set();
  model.rd.forEach((date, index) => {
    const month = date.slice(0, 7);
    years.add(date.slice(0, 4));
    if (!byMonth.has(month)) byMonth.set(month, {returns: [], funded: false, pnl: 0});
    const entry = byMonth.get(month);
    entry.returns.push(model.pr[index]);
    entry.funded = entry.funded || !model.fundedPeriods || Boolean(model.fundedPeriods[index]);
    entry.pnl += model.intervalPnl?.[index] ?? NaN;
  });

  const percentageCell = (rate, annual = false) => {
    const value = `${rate > 0 ? '+' : ''}${(rate * 100).toFixed(1)}%`;
    return `<td style="${heatColor(rate, annual ? .30 : .10)}">${value}</td>`;
  };
  const rows = [...years].sort().reverse().map(year => {
    const entries = Array.from({length: 12}, (_, index) => byMonth.get(year + '-' + String(index + 1).padStart(2, '0')));
    const rates = entries.map(entry => {
      const rate = entry?.funded ? compound(entry.returns) : NaN;
      return Number.isFinite(rate) ? rate : 0;
    });
    const observedMonths = entries.filter(Boolean);
    const yearRate = compound(rates);
    const yearTotal = observedMonths.length ? sum(observedMonths.map(entry => entry.pnl)) : NaN;
    return {year, rates, yearRate, amounts: entries.map(entry => entry?.pnl), yearTotal};
  });
  const percentageCells = row => row.rates.map(rate => percentageCell(rate)).join('') + percentageCell(row.yearRate, true);
  return `<header class="panel-head"><h3>Monthly returns (%)</h3>${method ? `<p>${method}</p>` : ''}</header>
    <p class="table-hint">Swipe horizontally to see all months.</p>
    ${monthlyHeatmap('Monthly returns in percent', 'monthly-percentage-table', rows, percentageCells)}
    <header class="panel-head"><h3>Monthly PnL (EUR)</h3><p>Change in NAV after accounting for deposits, withdrawals, and transfers.</p></header>
    ${monthlyEuroHeatmap('Monthly PnL in euros', 'monthly-pnl-table', rows)}
    <p class="unit-note">*Year figures cover the displayed period. Unavailable percentage returns count as zero. EUR colors scale separately to the largest absolute monthly and yearly PnL shown.</p>`;
}
function exactTerminal() {
  return `<article class="panel terminal exact-terminal">
    <div class="terminal-top">
      <div>
        <div class="eyebrow">Portfolio performance index</div>
        <div class="nav-value">—</div>
        <p class="terminal-note"></p>
      </div>
    </div>
    <div class="indicator-head"><strong>Performance index + Bollinger Bands</strong><span>20 observations · ±2σ</span></div>
    <div class="legend"><span><i class="swatch" style="background:#42d9ad"></i>Performance index</span><span><i class="swatch" style="background:#b1a3ed"></i>20-observation average</span><span><i class="swatch" style="background:#607e9c"></i>Bollinger range</span></div>
    <div class="plot-frame"></div>
    <div class="indicator-head"><strong>MACD</strong><span>12 / 26 / 9 · histogram = MACD − signal</span></div>
    <div class="legend"><span><i class="swatch" style="background:#65b9ff"></i>MACD</span><span><i class="swatch" style="background:#edb85e"></i>Signal</span><span><i class="swatch" style="background:#42d9ad"></i>Positive / negative histogram</span></div>
    <div class="plot-frame"></div>
    <div class="indicator-head"><strong>RSI (14)</strong><span>Reference levels 30 / 70</span></div>
    <div class="plot-frame"></div>
  </article>`;
}
renderAnalyticsExperience=range=>{enhancedAnalyticsRender(range);let a=analyticsModel(range),sections=[...document.querySelectorAll('#analytics .report-section')],find=t=>sections.find(s=>s.querySelector('h2')?.textContent===t),terminal=find('Portfolio chart'),monthly=find('Monthly returns');if(terminal)terminal.innerHTML=`<header class="section-head"><div><h2>Portfolio chart</h2><p>Daily portfolio NAV with Bollinger Bands and momentum indicators.</p></div></header>${exactTerminal()}`;if(monthly){monthly.className='report-section exact-section';monthly.innerHTML=`<article class="panel exact-panel">${exactMonthlyReturns(a)}</article>`}};
const exactCoreRender=renderAnalyticsExperience;function exactCalendarReturns(a){let years=[...new Set(a.rd.map(d=>d.slice(0,4)))],vals=years.map(y=>{let r=a.pr.filter((_,i)=>a.rd[i]?.startsWith(y));return r.length?compound(r):NaN}),finite=vals.filter(Number.isFinite),lo=Math.min(0,...finite),hi=Math.max(0,...finite),span=hi-lo||1,W=920,H=270,L=62,R=24,T=15,B=38,plotW=W-L-R,plotH=H-T-B,y=v=>T+(hi-v)/span*plotH,zero=y(0),step=plotW/Math.max(1,years.length),bar=Math.min(28,step*.62);return `<header class="panel-head"><h3>Calendar-year returns</h3></header><div class="plot-frame"><svg class="calendar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendar-year returns bar chart">${Array.from({length:5},(_,i)=>{let v=lo+(hi-lo)*i/4,yy=y(v);return `<path d="M${L} ${yy}H${W-R}" stroke="#edf1f4"/><text x="${L-9}" y="${yy+4}" text-anchor="end">${Math.round(v*100)}%</text>`}).join('')}<path d="M${L} ${zero}H${W-R}" stroke="#b8c5cb"/>${vals.map((v,i)=>{if(!Number.isFinite(v))return '';let x=L+i*step+(step-bar)/2,yy=v>=0?y(v):zero,h=Math.max(1,Math.abs(y(v)-zero)),c=v>=0?'#087c62':'#a53045';return `<g><rect x="${x}" y="${yy}" width="${bar}" height="${h}" rx="2" fill="${c}"><title>${years[i]}: ${(v*100).toFixed(2)}%</title></rect><text x="${x+bar/2}" y="${H-16}" text-anchor="middle">${years[i]}</text></g>`}).join('')}</svg></div>`}renderAnalyticsExperience=range=>{exactCoreRender(range);let calendar=[...document.querySelectorAll('#analytics .report-section')].find(s=>s.querySelector('h2')?.textContent==='Calendar-year returns');if(calendar){calendar.className='report-section exact-section';calendar.innerHTML=`<article class="panel exact-panel">${exactCalendarReturns(analyticsModel(range))}</article>`}};
const analyticsNav=document.querySelector('nav button[data-page="Analytics"]'),overviewNav=document.querySelector('nav button[data-page="Overview"]');if(analyticsNav&&overviewNav){analyticsNav.innerHTML='▥ &nbsp; Performance';overviewNav.after(analyticsNav)}const ledgerCard=$('importRows')?.closest('.card');if(ledgerCard){ledgerCard.hidden=true;ledgerCard.setAttribute('aria-hidden','true')}$('importRows').innerHTML='';showImports=()=>{$('importCount').textContent=imported.length+' saved transactions';$('importRows').innerHTML='';$('activity').textContent=imported.length?imported.length+' imported statement records. Open Transactions to browse them in batches of 100.':'No imported statements.'};let transactionLimit=100,transactionObserver;function scopedTransactionRecords(){return portfolioRecords().filter(r=>!['OpenPosition','CashReportCurrency','ConversionRate','EquitySummaryByReportDateInBase'].includes(r.type))}
let transactionRecords = scopedTransactionRecords;
const transactionSort = {key: null, direction: 'asc'};
const transactionColumns = [
  {key: 'date', label: 'Date & time', value: record => tableDateValue(record.date)},
  {key: 'broker', label: 'Broker', value: record => record.broker, text: true},
  {key: 'type', label: 'Type', value: record => record.type, text: true},
  {key: 'asset', label: 'Asset', value: record => record.symbol, text: true},
  {key: 'quantity', label: 'Quantity', value: record => tableNumber(record.quantity)},
  {key: 'amount', label: 'Amount', value: record => tableNumber(record.amount)},
  {key: 'currency', label: 'Currency', value: record => record.currency, text: true}
];
const transactionDescription = {key: 'description', label: 'Description', value: record => record.fields?.description, text: true};
let transactionBatch;

function renderTransactionBatch(reset = false) {
  if (reset || !transactionBatch) {
    transactionLimit = 100;
    const records = transactionRecords();
    const hasFundTransactions = records.some(record => record.broker === mfCentralBroker);
    const columns = hasFundTransactions ? [...transactionColumns, transactionDescription] : transactionColumns;
    transactionBatch = {columns, records: sortTableRows(records, columns, transactionSort)};
  }
  const {columns, records} = transactionBatch;
  const shown = records.slice(0, transactionLimit);
  const rows = shown.map(record => {
    const cells = [formatTransactionDate(record.date), record.broker, record.type, record.symbol, record.quantity, record.amount, record.currency];
    if (columns.includes(transactionDescription)) cells.push(record.fields?.description || '');
    return cells;
  });
  const status = shown.length < records.length
    ? `Showing ${shown.length} of ${records.length} · scroll for more` : `${records.length} transactions shown`;
  const activity = $('activity');
  const scrollLeft = activity.querySelector('.report-table')?.scrollLeft;
  activity.innerHTML = table(columns.map(column => column.label), rows) + `<div id="transactionSentinel" class="transaction-sentinel" role="status">${status}</div>`;
  const transactionTable = activity.querySelector('table');
  bindTableSorting(transactionTable, columns, transactionSort, () => renderTransactionBatch(true));
  if (scrollLeft) transactionTable.parentElement.scrollLeft = scrollLeft;
  transactionObserver?.disconnect();
  const sentinel = $('transactionSentinel');
  if (sentinel && shown.length < records.length) {
    transactionObserver = new IntersectionObserver(entries => {
      if (sentinel.isConnected && entries.some(entry => entry.isIntersecting)) {
        transactionLimit = Math.min(transactionLimit + 100, records.length);
        renderTransactionBatch();
      }
    }, {rootMargin: '300px 0px'});
    transactionObserver.observe(sentinel);
  }
  return transactionTable;
}
renderTransactionBatch(true);

/* Performance returns use cash-flow-adjusted TWR; NAV charts retain actual account values. */
const navBasedAnalyticsModel=analyticsModel;
analyticsModel=range=>{let model=navBasedAnalyticsModel(range),dates=model.dates||[],portfolio=model.portfolio||[];if(dates.length<2)return {...model,performance:portfolio,flowAdjusted:false};let fxHistory=new Map();for(let record of [...portfolioLedger()].sort((a,b)=>String(a.date).localeCompare(String(b.date)))){let currency=String(record.currency||record.fields?.fromCurrency||'').toUpperCase(),rate=n(record.fields?.fxRateToBase);if(record.type==='ConversionRate'&&record.fields?.toCurrency==='EUR')rate=n(record.fields?.rate);if(currency&&rate>0){if(!fxHistory.has(currency))fxHistory.set(currency,[]);fxHistory.get(currency).push([day(record.date),rate])}}let rateAt=(currency,date)=>{currency=String(currency||'').toUpperCase();if(currency==='EUR')return 1;let direct=n(prices['FX:'+currency]?.[date]);if(direct>0)return direct;let history=fxHistory.get(currency)||[],match=history.filter(([d])=>d<=date).at(-1);return match?.[1]};let flows=new Map();for(let record of imported){let type=String(record.type||''),hasDeposit=/deposit/i.test(type),hasWithdrawal=/withdrawal/i.test(type);if(!hasDeposit&&!hasWithdrawal)continue;let date=day(record.date),amount=n(record.amount),rate=n(record.fields?.fxRateToBase);if(!(rate>0))rate=rateAt(record.currency,date);if(!Number.isFinite(amount)||!(rate>0))continue;if(hasDeposit&&!hasWithdrawal)amount=Math.abs(amount);else if(hasWithdrawal&&!hasDeposit)amount=-Math.abs(amount);flows.set(date,(flows.get(date)||0)+amount*rate)}let intervalFlow=(from,to)=>{let total=0;for(let [date,value] of flows)if(date>from&&date<=to)total+=value;return total},pr=dates.slice(1).map((date,index)=>{let previous=portfolio[index],value=portfolio[index+1],externalFlow=intervalFlow(dates[index],date),result=(value-externalFlow)/previous-1;return Number.isFinite(result)&&result>-1?result:NaN}),performance=[100];for(let value of pr){let previous=performance.at(-1);performance.push(Number.isFinite(value)&&Number.isFinite(previous)?previous*(1+value):NaN)}let performanceByDate=new Map(dates.map((date,index)=>[date,performance[index]])),common=model.common||[],pv=common.map(date=>performanceByDate.get(date)),returns=series=>series.slice(1).map((value,index)=>value/series[index]-1),ddSeries=series=>{let high=-Infinity;return series.map(value=>{if(!Number.isFinite(value))return NaN;high=Math.max(high,value);return value/high-1})},metric=series=>{let values=series===portfolio?performance:series,r=series===portfolio?pr:returns(values),finiteReturns=r.filter(Number.isFinite),draw=ddSeries(values).filter(Number.isFinite),span=values.length>1?(Date.parse(dates.at(-1))-Date.parse(dates[0]))/31557600000:0,first=values.find(Number.isFinite),last=[...values].reverse().find(Number.isFinite),cagr=span>0&&first>0&&last>0?(last/first)**(1/span)-1:NaN,total=first>0&&last>0?last/first-1:NaN;return [pct(cagr),pct(finiteReturns.length>1?sd(finiteReturns)*Math.sqrt(252):NaN),num(finiteReturns.length>1?(avg(finiteReturns)-rf)/sd(finiteReturns)*Math.sqrt(252):NaN),pct(draw.length?Math.min(...draw):NaN),pct(total)]};return {...model,pr,rd:dates.slice(1),performance,pv,ddSeries,metric,flowAdjusted:true}};
function exactWorstDrawdowns(a){let rows=drawdownEpisodes(a.performance,a.dates,a.segmentStarts);return `<p class="table-hint">Swipe horizontally to see all columns.</p><div class="table-scroll" tabindex="0" role="region" aria-label="Worst drawdowns table"><table><thead><tr><th scope="col">Depth</th><th scope="col">Peak</th><th scope="col">Trough</th><th scope="col">Recovery</th><th scope="col">Fall (days)</th><th scope="col">Recovery (days)</th><th scope="col">Total (days)</th></tr></thead><tbody>${rows.map(row=>{let fall=Math.round((Date.parse(row[1])-Date.parse(row[0]))/86400000),recovery=Math.round((Date.parse(row[4])-Date.parse(row[1]))/86400000);return `<tr><td>${pct(row[3])}</td><td>${reportDate(row[0])}</td><td>${reportDate(row[1])}</td><td>${reportDate(row[2])}</td><td>${fall}</td><td>${recovery}</td><td>${fall+recovery}</td></tr>`}).join('') || '<tr><td colspan="7">No drawdown episodes in the selected period.</td></tr>'}</tbody></table></div>`}
