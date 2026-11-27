# Folio Tracker file map

## Page structure

- `index.html` — semantic page markup, navigation, panels, forms, and empty render targets.

## Styles

- `css/base.css` — foundational layout, tables, cards, inputs, and original responsive rules.
- `css/dashboard.css` — primary Folio Tracker theme, report panels, charts, terminal, heatmaps, and responsive presentation.
- `css/features.css` — feature-specific styles added for account metrics, holdings, dividends, warnings, and cash cards.
- `css/overview.css` — Overview metric layout and combined portfolio value/P&L presentation.
- `css/dividends.css` — dividend view switcher, monthly heatmaps, and responsive dividend report styles.

Stylesheets load in the order listed above. Later files intentionally override earlier rules.

## JavaScript

- `js/app.js` — imports, parsing, portfolio reconstruction, storage, navigation, account filters, holdings, dividends, transactions, warnings, and the main refresh pipeline.
- `js/portfolio-flows.js` — classifies external flows and cross-account cash or position transfers for TWR and MWR.
- `js/performance-charts.js` — benchmark-relative metrics and the Bollinger, MACD, RSI, and linked technical-chart behavior.
- `js/dividend-views.js` — monthly dividend heatmap and detailed-report view switching.
- `js/overview-pnl.js` — combined Portfolio value and P&L card state, color, and metric help text.

The scripts load at the end of the document in the order listed above. Keep that order because the chart layer extends functions defined by the main application.

## Common change locations

- Broker parsing or multi-file imports: `js/app.js`
- Holdings, cash, dividends, or transaction filters: `js/app.js`
- Performance calculations and charts: `js/performance-charts.js`
- Colors, spacing, tables, and responsive design: `css/dashboard.css` or `css/features.css`
- Navigation or static form copy: `index.html`
