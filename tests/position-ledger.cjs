// Run with node tests/position-ledger.cjs. The app's classic scripts share one global scope.
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const context = vm.createContext({
  window: {}, prices: {}, analyticsModel() {},
  day: date => date.slice(0, 10),
  n: value => value == null || value === '' ? NaN : Number(value),
  sum: values => values.reduce((a, b) => a + b, 0)
});
for (const file of ['position-ledger.js', 'portfolio-flows.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
}
const {analyze, positionTransfers, performanceForNav} = context.window.portfolioFlowTools;
const reconstruct = records => context.reconstructPositions(records, positionTransfers(records)).positions;
const row = (a, date, type, quantity, fields) => ({broker: 'IBKR', currency: 'EUR', symbol: 'XYZ',
  date, type, quantity, fields: {statementSlot: a, accountLabel: a, ...fields}});
const snapshot = row('A', '2026-01-01', 'OpenPosition', 10, {costBasisMoney: '1000', positionValue: '1000'});
const sale = row('A', '2026-02-01', 'SELL', 4, {tradePrice: '110'});
let [position] = reconstruct([sale, snapshot]);
assert.equal(position.units, 6);
assert.equal(position.cost, 600);
assert.equal(position.units * position.last - position.cost, 60);
assert.equal(reconstruct([snapshot, {...sale, fields: {...sale.fields, costBasis: '380'}}])[0].cost, 620);
assert.equal(reconstruct([snapshot, {...sale, quantity: 10}]).length, 0);
assert(Number.isNaN(reconstruct([row('A', '2026-02-01', 'BUY', 2, {})])[0].cost));

const buy1 = row('A', '2025-12-01', 'BUY', 4, {tradePrice: 70});
const buy2 = row('A', '2025-12-02', 'BUY', 6, {tradePrice: 120});
assert.equal(reconstruct([buy1, buy2, snapshot, sale])[0].cost, 720);
const route = {type: 'INTERNAL', description: 'Transfer from A to B'};
const incoming = row('B', '2026-01-15', 'Transfer', 10, {...route, direction: 'IN', transactionID: 'credit', positionAmount: 1000});
const outgoing = row('A', '2026-01-15', 'Transfer', -10, {...route, direction: 'OUT', transactionID: 'debit', positionAmount: -1000});
const ledger = [buy1, buy2, snapshot, incoming, outgoing, row('B', '2026-02-01', 'SELL', 4, {tradePrice: 110})];
[position] = reconstruct(ledger);
assert.equal(reconstruct(ledger).length, 1);
assert.equal(position.account, 'B');
assert.equal(position.cost, 720);
assert.equal(context.reconstructPositions(ledger, positionTransfers(ledger)).saleBasis.get(ledger[5]), 280);
assert.equal(reconstruct([...ledger, row('B', '2026-02-02', 'SELL', 6, {tradePrice: 110})]).length, 0);

const cash = [outgoing, incoming].map(r => ({...r, symbol: 'Cash', quantity: '',
  fields: {...r.fields, assetCategory: 'CASH', cashTransfer: r.fields.direction === 'OUT' ? -500 : 500}}));
const net = (records, options) => analyze(records, options).externalFlows.reduce((s, f) => s + f.amount, 0);
for (const records of [[cash[0]], [cash[1]], cash]) {
  assert.equal(net(records, {account: 'IBKR|A'}), -500);
  assert.equal(net(records, {account: 'IBKR|B'}), 500);
}
assert.equal(net(cash), 0);
assert.equal(net([...cash, ...cash], {account: 'IBKR|B'}), 500);
assert.equal(net(context.recordsForAccount([incoming], 'IBKR|A')), -1000);

// Existing Flex imports saved the counterparty in accountLabel.
const initialNav = 2991.72;
const endingNav = 7.18;
const oldPosition = {...snapshot, fields: {...snapshot.fields, costBasisMoney: '2984.54', positionValue: '2984.54', conid: '123'}};
const legacyOutbound = {...row('B', '2026-01-15', 'Transfer', 10, {
  accountId: 'A', account: 'B', type: 'Internal', direction: 'OUT',
  positionAmountInBase: '2984.54', transactionID: 'out-123', conid: '123'
}), symbol: 'XYZ changed'};
const legacyInbound = {...legacyOutbound, fields: {...legacyOutbound.fields, accountLabel: 'A',
  accountId: 'B', account: 'A', direction: 'IN', transactionID: 'in-123'}};
assert.equal(reconstruct([oldPosition, legacyOutbound]).length, 0);
assert.equal(reconstruct([oldPosition, legacyOutbound, legacyInbound])[0].account, 'B');
assert.equal(net([oldPosition, legacyOutbound, legacyInbound]), 0);
assert.equal(net([oldPosition, legacyOutbound]), -2984.54);
const outflow = net([oldPosition, legacyOutbound, legacyInbound], {account: 'IBKR|A'});
assert.equal(outflow, -2984.54);
assert(Math.abs((endingNav - outflow) / initialNav - 1) < 1e-12);
assert(Math.abs((endingNav - 10 - outflow) / initialNav - 1 + 10 / initialNav) < 1e-12);
assert.equal(net([oldPosition, legacyOutbound, {...legacyOutbound, fields: {...legacyOutbound.fields, accountLabel: 'A'}}]), -2984.54);

const legacyNoMark = {...legacyOutbound, fields: {...legacyOutbound.fields, positionAmountInBase: ''}};
assert.equal(analyze([oldPosition, legacyNoMark], {account: 'IBKR|A'}).unresolvedDates[0], '2026-01-15');
const pricedTransfer = {...legacyNoMark, fields: {...legacyNoMark.fields, transferPrice: '298.454'}};
assert.equal(net([oldPosition, pricedTransfer]), -2984.54);
const empty = {...snapshot, symbol: '', date: '2026-03-01', fields: {...snapshot.fields, emptySnapshot: true}};
assert.equal(reconstruct([snapshot, empty]).length, 0);

const cashActivity = cash.map(leg => ({...leg, type: 'Deposits/Withdrawals', amount: leg.fields.cashTransfer,
  fields: {accountLabel: leg.fields.accountLabel, description: 'Transfer from A to B'}}));
const dates = ['2026-01-14', '2026-01-15'];
for (const transfers of [cashActivity, cash, [...cashActivity, ...cash]]) {
  for (const [account, values, expectedFlow] of [['A', [500, 0], -500], ['B', [0, 500], 500]]) {
    const result = performanceForNav(dates, values, analyze(transfers, {account: 'IBKR|' + account}));
    assert.equal(result.pnl, 0);
    assert.equal(result.performance[1], 100);
    assert.equal(result.netFlow, expectedFlow);
  }
  assert.equal(performanceForNav(dates, [500, 500], analyze(transfers)).pnl, 0);
}
for (const [account, values] of [['A', [2991.72, 7.18]], ['B', [20, 3004.54]]]) {
  const result = performanceForNav(dates, values, analyze([legacyOutbound, legacyInbound], {account: 'IBKR|' + account}));
  assert(Math.abs(result.pnl) < 1e-10);
  assert(Math.abs(result.performance[1] - 100) < 1e-10);
}
const actualGain = performanceForNav(dates, [500, 10], analyze(cashActivity, {account: 'IBKR|A'}));
assert.equal(actualGain.pnl, 10);
assert.equal(actualGain.intervalPnl[0], 10);
assert.equal(actualGain.performance[1], 102);
const unpriced = performanceForNav(dates, [2991.72, 7.18], analyze([oldPosition, legacyNoMark], {account: 'IBKR|A'}));
assert(Number.isNaN(unpriced.pnl));
assert(Number.isNaN(unpriced.intervalPnl[0]));
assert(Number.isNaN(unpriced.performance[1]));
const laterInbound = {...cash[1], date: '2026-01-16'};
const transit = performanceForNav([...dates, laterInbound.date], [500, 0, 500], analyze([cash[0], laterInbound]));
assert.deepEqual(Array.from(transit.performance), [100, 100, 100]);
assert.equal(transit.netFlow, 0);
assert.equal(transit.pnl, 0);
const marketDates = ['2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16'];
const afterDeposit = performanceForNav(marketDates, [1000, 800, 1300, 1170], analyze(cash, {account: 'IBKR|B'}));
assert.deepEqual(Array.from(afterDeposit.performance), [100, 80, 80, 72]);
assert.deepEqual(Array.from(afterDeposit.intervalPnl), [-200, 0, -130]);

const fundingDates = ['2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16', '2026-01-17'];
const reFund = [{date: fundingDates[3], amount: 500}];
const balancedExit = performanceForNav(fundingDates, [1000, 0, 0, 500, 550], {
  externalFlows: [{date: fundingDates[1], amount: -1000}, ...reFund], unresolvedDates: []
});
assert.deepEqual(Array.from(balancedExit.performance, Math.round), [100, 100, 100, 100, 110]);
assert.equal(balancedExit.segmentStarts.includes(true), false);
const missingExit = performanceForNav(fundingDates, [1000, 0, 0, 500, 550], {
  externalFlows: reFund, unresolvedDates: [fundingDates[1]]
});
assert.deepEqual(Array.from(missingExit.performance, Math.round), [100, NaN, NaN, 100, 110]);
assert.equal(missingExit.segmentStarts[3], true);
assert(Number.isNaN(missingExit.pnl));
const wipeout = performanceForNav(fundingDates, [1000, 0, 0, 500, 450], {externalFlows: reFund, unresolvedDates: []});
assert.deepEqual(Array.from(wipeout.performance), [100, 0, 0, 100, 90]);
assert.equal(wipeout.segmentStarts[3], true);
const drawdowns = context.window.portfolioFlowTools.drawdownSeries(wipeout.performance, wipeout.segmentStarts);
assert.equal(drawdowns[1], -1);
assert.equal(drawdowns[3], 0);
assert(Math.abs(drawdowns[4] + 0.1) < 1e-12);

const missingFundingDate = performanceForNav(fundingDates, [1000, 0, 0, 500, 550], {
  externalFlows: [{date: fundingDates[1], amount: -1000}], unresolvedDates: []
});
assert.equal(missingFundingDate.segmentStarts[3], true);
assert(Math.abs(missingFundingDate.performance[4] - 110) < 1e-12);
const stockRefill = row('A', fundingDates[3], 'Transfer', 5, {
  type: 'ACATS', direction: 'IN', assetCategory: 'STK', positionAmountInBase: '500'
});
const cashExit = {...cash[0], date: fundingDates[1], fields: {...cash[0].fields, cashTransfer: '-1000'}};
const mixedRefill = performanceForNav(fundingDates, [1000, 0, 0, 500, 550], analyze([cashExit, stockRefill], {account: 'IBKR|A'}));
assert.deepEqual(Array.from(mixedRefill.performance, Math.round), [100, 100, 100, 100, 110]);
const newlyFunded = performanceForNav(dates, [0, 510], analyze(cashActivity, {account: 'IBKR|B'}));
assert.equal(newlyFunded.pnl, 10);
assert.equal(newlyFunded.performance[1], 102);
const dormant = performanceForNav(fundingDates, [0, 0, 0, 0, 0], {externalFlows: [], unresolvedDates: []});
assert(dormant.fundedPeriods.every(period => period === null));
assert.deepEqual(balancedExit.fundedPeriods.map(Boolean).join(','), 'true,false,false,true');
const firstFundedGain = performanceForNav(fundingDates, [1000, 0, 0, 510, 510], {
  externalFlows: reFund, unresolvedDates: [fundingDates[1]]
});
assert.equal(firstFundedGain.segmentStarts[2], true);
assert.equal(firstFundedGain.performance[3], 102);

const {moneyWeighted, benchmarkWithFlows, lastMeasuredSpan} = context.window.portfolioFlowTools;
const near = (actual, expected) => assert(Math.abs(actual - expected) < 1e-10, `${actual} should equal ${expected}`);
const [start, gain, exit, idle, end] = fundingDates;
const fullWithdrawal = [{date: exit, amount: -1100}];
const atWithdrawal = moneyWeighted(start, 1000, exit, 0, fullWithdrawal);
const afterWithdrawal = moneyWeighted(start, 1000, end, 0, fullWithdrawal);
near(afterWithdrawal.cumulative, .1);
assert.equal(afterWithdrawal.annualized, atWithdrawal.annualized);
const twoFundedSpans = performanceForNav(fundingDates, [1000, 1100, 0, 500, 550], {
  externalFlows: fullWithdrawal.concat(reFund), unresolvedDates: []
});
assert.deepEqual(Array.from(twoFundedSpans.performance, Math.round), [100, 110, 110, 110, 121]);
near(lastMeasuredSpan(twoFundedSpans.performance, twoFundedSpans.segmentStarts, twoFundedSpans.fundedPeriods).cumulative, .21);
const unknownExit = performanceForNav(fundingDates, [1000, 1100, 0, 0, 500], {
  externalFlows: [{date: end, amount: 500}], unresolvedDates: [exit]
});
const priorReturn = lastMeasuredSpan(unknownExit.performance, unknownExit.segmentStarts, unknownExit.fundedPeriods);
assert.equal(priorReturn.end, 1);
near(priorReturn.cumulative, .1);

const benchmarkCloses = {[start]: 100, [gain]: 105, [exit]: 108, [end]: 110};
const datedFlows = [{date: gain, amount: 210}, {date: idle, amount: -108}];
const endingBenchmark = benchmarkWithFlows(start, 1000, end, datedFlows, benchmarkCloses);
near(endingBenchmark, 1210);
const benchmarkReturn = moneyWeighted(start, 1000, end, endingBenchmark, datedFlows);
const dailyGrowth = (1 + benchmarkReturn.cumulative) ** .25;
near(-1000 - 210 / dailyGrowth + 108 / dailyGrowth ** 3 + 1210 / dailyGrowth ** 4, 0);
assert(Number.isFinite(benchmarkReturn.annualized));
near(benchmarkWithFlows(start, 1000, exit, fullWithdrawal, benchmarkCloses), -20);
assert(Number.isNaN(benchmarkWithFlows(start, 1000, end, datedFlows, {[gain]: 105})));

const {returnRiskMetrics} = context.window.portfolioFlowTools;
const risk = returns => returnRiskMetrics(returns.map(result => ({result, duration: 86400000})));
assert(Number.isNaN(returnRiskMetrics(dormant.fundedPeriods).sharpe));
assert.equal(risk([0, 0, 0]).volatility, 0);
assert(Number.isNaN(risk([0, 0, 0]).sharpe));
assert(Number.isNaN(risk([1e-9, -1e-9, 0]).sharpe));
assert(risk([-.02, .005, -.01]).sharpe < 0);

const brokerSnapshot = {...snapshot, fields: {...snapshot.fields, costBasisMoney: '', fifoPnlUnrealized: '200'}};
assert.equal(reconstruct([brokerSnapshot])[0].cost, 800);
const option = {...snapshot, quantity: '2', fields: {...snapshot.fields, costBasisMoney: '', positionValue: '',
  fifoPnlUnrealized: '75', markPrice: '2.5', multiplier: '100'}};
const optionHolding = reconstruct([option])[0];
assert.equal(optionHolding.value, 500);
assert.equal(optionHolding.cost, 425);
assert.equal(optionHolding.last, 2.5);

const nav = (account, date, total) => row(account, date, 'EquitySummaryByReportDateInBase', 0, {total});
const complete = [nav('A', '2026-01-14', 500), nav('B', '2026-01-14', 0), nav('A', '2026-01-15', 0),
  nav('A', '2026-01-16', 0), nav('B', '2026-01-16', 500)];
const combined = context.reportedNavSeries(complete);
assert.deepEqual(Object.entries(combined), [['2026-01-14', 500], ['2026-01-16', 500]]);
const usdNav = {...nav('C', '2026-01-14', 100), currency:'USD'};
const rate = {...row('C', '2026-01-13', 'ConversionRate', '', {toCurrency:'EUR', rate:'0.9'}), currency:'USD'};
assert.equal(context.reportedNavSeries([usdNav], context.window.portfolioFlowTools.rateLookup([rate]))['2026-01-14'], 90);
assert.equal(performanceForNav(Object.keys(combined), Object.values(combined), analyze(cashActivity)).pnl, 0);

// Flex descriptions can append a model name to the account ID, or list
// only the other account. The account ID on the transaction owns the leg.
const ids = ['U100001', 'U100002'];
const accountRows = [nav(ids[0], dates[0], 2991.72), nav(ids[1], dates[0], 20)];
const describedCash = ids.map((id, index) => ({
  ...row(id, dates[1], 'Internal Transfer', '', {
    description: 'Cash Transfer From U100001/Independent to U100002/Model Portfolio'
  }),
  symbol: 'EUR', amount: index ? 2984.54 : -2984.54
}));
for (const list of [describedCash, [describedCash[0]], [describedCash[1]]]) {
  const records = [...accountRows, ...list];
  assert.equal(net(context.recordsForAccount(records, 'IBKR|U100001')), -2984.54);
  assert.equal(net(context.recordsForAccount(records, 'IBKR|U100002')), 2984.54);
  assert.equal(net(records), 0);
}
const amountOnly = {...describedCash[0], fields: {...describedCash[0].fields, description: ''}};
assert.equal(net([amountOnly], {account: 'IBKR|U100001'}), -2984.54);
const tradeTransfers = ids.map((id, index) => row(id, dates[1], 'TradeTransfer', 10, {
  accountId: id, brokerAccount: ids[1 - index], conid: '123', currency: 'EUR',
  deliveredReceived: index ? 'Received' : 'Delivered', closePrice: '298.454'
}));
const aSnapshot = {...oldPosition, fields: {...oldPosition.fields, accountLabel: ids[0]}};
const stockLedger = [...accountRows, aSnapshot, ...tradeTransfers];
assert.equal(reconstruct(stockLedger).length, 1);
assert.equal(reconstruct(stockLedger)[0].account, ids[1]);
assert.equal(net(stockLedger), 0);
assert.equal(net([...stockLedger, {...tradeTransfers[0], type: 'Transfer'}], {account: 'IBKR|' + ids[0]}), -2984.54);
for (const [id, values] of [[ids[0], [2991.72, 7.18]], [ids[1], [20, 3004.54]]]) {
  const scoped = context.recordsForAccount(stockLedger, 'IBKR|' + id);
  assert.equal(performanceForNav(dates, values, analyze(scoped)).pnl, 0);
}
console.log('Position, basis and account transfer regression checks passed.');
