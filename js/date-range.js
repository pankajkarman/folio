const periodPresets = [
  ['1d', '1D'], ['1w', '1W'], ['1m', '1M'], ['2m', '2M'], ['3m', '3M'], ['6m', '6M'],
  ['ytd', 'YTD'], ['1y', '1Y'], ['3y', '3Y'], ['5y', '5Y'], ['10y', '10Y'], ['all', 'All']
];

function createPeriodSelector(id, label, buttonClass, onChange) {
  const selector = document.createElement('div');
  selector.className = 'date-period-selector';
  selector.innerHTML = `
    <div class="${buttonClass}" role="group" aria-label="${label}">
      ${periodPresets.map(([key, text]) => `<button type="button" value="${key}" aria-pressed="${key === 'all'}">${text}</button>`).join('')}
      <button type="button" aria-pressed="false" aria-expanded="false" aria-controls="${id}">Custom</button>
    </div>
    <form id="${id}" class="custom-date-range" aria-label="Custom date range" hidden>
      <label>Start date <input type="date" name="start" max="9999-12-31" required></label>
      <label>End date <input type="date" name="end" max="9999-12-31" required></label>
      <button class="primary" type="submit">Apply</button>
    </form>`;

  const buttons = selector.querySelectorAll('[aria-pressed]');
  const custom = selector.querySelector('[aria-controls]');
  const form = selector.querySelector('form');
  const start = form.elements.namedItem('start');
  const end = form.elements.namedItem('end');
  let appliedDates;

  const showDates = open => {
    form.hidden = !open;
    custom.setAttribute('aria-expanded', String(open));
    if (!open) {
      start.value = appliedDates?.start || '';
      end.value = appliedDates?.end || '';
      end.setCustomValidity('');
    }
  };
  const markRange = button => {
    for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
  };
  const selectRange = (button, range) => {
    const focus = selector.contains(document.activeElement) ? document.activeElement : null;
    markRange(button);
    onChange(range);
    if (focus && document.activeElement === document.body) focus.focus({preventScroll: true});
  };

  selector.firstElementChild.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button === custom) {
      showDates(form.hidden);
      return;
    }
    showDates(false);
    if (button.getAttribute('aria-pressed') !== 'true') selectRange(button, button.value);
  });

  const validateDates = () => {
    end.setCustomValidity(start.value && end.value && start.valueAsNumber > end.valueAsNumber
      ? 'End date must be on or after the start date.' : '');
  };
  form.addEventListener('input', validateDates);
  form.addEventListener('submit', event => {
    event.preventDefault();
    validateDates();
    if (!form.reportValidity()) return;
    appliedDates = {start: start.value, end: end.value};
    selectRange(custom, appliedDates);
  });

  document.addEventListener('portfoliosourcechange', () => {
    appliedDates = undefined;
    showDates(false);
    markRange(selector.querySelector('button[value="all"]'));
    onChange('all', false);
  });
  return selector;
}
