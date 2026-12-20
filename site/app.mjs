import { coverageLabel, formatDate, formatPeriod, formatSnow, formatTime, isStale, snowMark, thresholdLegend, validateDataset } from './display.mjs';

const grid = document.querySelector('#grid');
const header = document.querySelector('#dates');
const rows = document.querySelector('#rows');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const detail = document.querySelector('#detail');
const reading = document.querySelector('#reading');
const thresholdKey = document.querySelector('#threshold-key');
const thresholdMarks = document.querySelector('#threshold-marks');

function element(tag, className, text, role) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (role) node.setAttribute('role', role);
  return node;
}

function buildGrid(locations) {
  const partialColumns = new Set();
  for (const [column, { date }] of locations[0].daily.entries()) {
    const heading = element('div', 'date', undefined, 'columnheader');
    const partial = locations.every(place => place.daily[column].coverage === 'partial');
    if (partial) partialColumns.add(column);
    heading.setAttribute('aria-label', formatDate(date) + (partial ? ', partial day' : ''));
    heading.append(element('span', '', formatDate(date, { weekday: 'short' })),
      element('strong', '', formatDate(date, { day: 'numeric' })));
    if (partial) heading.lastChild.append(element('sup', '', '*'));
    header.append(heading);
  }
  locations.forEach((place, index) => {
    const row = element('div', 'line', undefined, 'row');
    if (index && place.state !== locations[index - 1].state) row.classList.add('new-state');
    const area = element('div', 'area', undefined, 'rowheader');
    area.setAttribute('aria-label', place.name + ', ' + place.state);
    area.append(element('span', 'name long', place.name), element('span', 'name short', place.shortName),
      element('span', 'state', place.state));
    row.append(area);
    for (const [column, day] of place.daily.entries()) {
      const mark = snowMark(day.snowfall_inches, place.thresholds);
      const cell = element('div', 'cell', undefined, 'gridcell');
      const button = element('button');
      button.dataset.column = column;
      button.tabIndex = -1;
      const symbol = element('span', 'mark ' + mark.size, mark.label);
      symbol.setAttribute('aria-hidden', 'true');
      if (mark.size === 'trace') symbol.replaceChildren(document.querySelector('.legend .flake').cloneNode(true));
      const amount = spokenInches(formatSnow(day.snowfall_inches));
      const threshold = spokenInches(mark.description);
      const description = day.coverage === 'unavailable' ? 'Forecast unavailable' :
        `${amount} forecast snowfall. ${threshold}. ${coverageLabel(day)}`;
      button.setAttribute('aria-label', `${place.name}, ${place.state}, ${formatDate(day.date)}, ${description}`);
      if (day.coverage === 'partial') {
        if (!partialColumns.has(column)) symbol.append(element('sup', '', '*'));
      }
      button.append(symbol);
      cell.append(button);
      row.append(cell);
    }
    rows.append(row);
  });
}

function spokenInches(text) {
  return text.replace('<', 'less than ').replace(/(\d+(?:\.\d+)?)″/g,
    (_, value) => value + (value === '1' ? ' inch' : ' inches'));
}

function setupScrolling() {
  let visible = 7;
  let width = 0;
  const first = () => width ? Math.round(rows.scrollLeft / width) : 0;

  function sync() {
    header.scrollLeft = rows.scrollLeft;
    previous.disabled = first() === 0;
    next.disabled = first() >= 7 - visible;
  }

  function goTo(column) {
    rows.scrollLeft = Math.max(0, Math.min(7 - visible, column)) * width;
    sync();
  }

  function reveal(column) {
    const start = first();
    if (column < start) goTo(column);
    if (column >= start + visible) goTo(column - visible + 1);
  }

  function size() {
    const start = first();
    const available = rows.clientWidth - header.firstElementChild.offsetWidth;
    visible = Math.max(1, Math.min(7, Math.floor(available / 56)));
    width = Math.max(56, available / visible);
    grid.style.setProperty('--column', width + 'px');
    document.querySelector('#navigation').hidden = visible === 7;
    goTo(start);
    const active = rows.querySelector('[aria-selected] button, button:focus');
    if (active) reveal(Number(active.dataset.column));
    // A mobile browser may adjust scrollLeft after laying out the new snap points.
    requestAnimationFrame(() => goTo(first()));
  }

  previous.addEventListener('click', () => goTo(first() - 1));
  next.addEventListener('click', () => goTo(first() + 1));
  rows.addEventListener('scroll', sync, { passive: true });
  size();
  const observer = new ResizeObserver(size);
  observer.observe(grid);
  observer.observe(header.firstElementChild);

  return reveal;
}

function setupSelection(locations, reveal) {
  const lines = [...rows.children];
  const buttons = lines.map(row => [...row.querySelectorAll('button')]);
  let current = buttons[0][0];
  current.tabIndex = 0;

  function focusCell(button) {
    current.tabIndex = -1;
    current = button;
    current.tabIndex = 0;
  }

  function clearSelection() {
    grid.querySelectorAll('.in-row, .in-column').forEach(node => node.classList.remove('in-row', 'in-column'));
    grid.querySelector('[aria-selected]')?.removeAttribute('aria-selected');
    detail.hidden = true;
    reading.replaceChildren();
    thresholdKey.hidden = true;
    thresholdMarks.replaceChildren();
  }

  function select(button) {
    const cell = button.parentElement;
    const active = cell.hasAttribute('aria-selected');
    clearSelection();
    focusCell(button);
    if (active) return;

    const line = cell.parentElement;
    const row = lines.indexOf(line);
    const column = buttons[row].indexOf(button);
    reveal(column);
    line.classList.add('in-row');
    // The first child is the area label in both the header and each row.
    for (const item of [header, ...lines]) item.children[column + 1].classList.add('in-column');
    cell.setAttribute('aria-selected', 'true');

    const place = locations[row];
    const day = place.daily[column];
    const values = element('p');
    values.append(element('span', '', formatDate(day.date)), element('span', '', formatSnow(day.snowfall_inches)));

    const source = place.source;
    const provider = element(source.url ? 'a' : 'span', '', source.provider);
    if (source.url) {
      provider.href = source.url;
      provider.target = '_blank';
      provider.rel = 'noopener noreferrer';
      provider.setAttribute('aria-label', source.provider + ' forecast for ' + place.name);
    }
    const info = element('div', 'source-time');
    info.append(provider, ' updated ' + formatTime(source.forecast_updated));
    const marks = thresholdLegend(place.thresholds).map(({ size, minimum }) => {
      const item = element('span', 'threshold-item');
      const circle = element('span', 'mark ' + size);
      circle.setAttribute('aria-hidden', 'true');
      item.append(circle, element('span', 'sr-only', size.replace('-', ' ') + ': '),
        element('span', '', minimum + '″'));
      return item;
    });
    thresholdMarks.replaceChildren(...marks);
    thresholdKey.hidden = false;
    detail.hidden = false;
    reading.replaceChildren(element('strong', '', place.name + ', ' + place.state), values,
      element('div', 'source-time', coverageLabel(day)), info);
  }

  rows.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) select(button);
  });
  rows.addEventListener('focusin', event => {
    if (event.target.matches('button')) {
      focusCell(event.target);
      reveal(Number(event.target.dataset.column));
    }
  });
  rows.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const row = lines.indexOf(current.closest('.line'));
    const col = buttons[row].indexOf(current);
    const target = {
      ArrowUp: buttons[row - 1]?.[col], ArrowDown: buttons[row + 1]?.[col],
      ArrowLeft: buttons[row][col - 1], ArrowRight: buttons[row][col + 1],
      Home: buttons[row][0], End: buttons[row].at(-1),
    };
    if (!Object.hasOwn(target, event.key)) return;
    event.preventDefault();
    const button = target[event.key];
    if (!button) return;
    // The browser's default focus scroll can skip several days to center a cell.
    button.focus({ preventScroll: true });
    const rect = button.getBoundingClientRect();
    if (rect.top < header.getBoundingClientRect().bottom || rect.bottom > window.innerHeight) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (!detail.hidden) select(button);
  });

  function dismiss() {
    clearSelection();
    current.focus();
  }
  document.querySelector('#close').addEventListener('click', dismiss);
  document.querySelector('#outlook').addEventListener('keydown', event => {
    if (event.key === 'Escape' && !detail.hidden) dismiss();
  });
}

async function loadForecast() {
  const message = document.querySelector('#load-message');
  const period = document.querySelector('#outlook-title');
  const updated = document.querySelector('#updated');
  const board = document.querySelector('#forecast');
  try {
    const response = await fetch('./data/forecast.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('No published forecast.');
    const data = validateDataset(await response.json());
    buildGrid(data.locations);
    document.querySelector('#example-warning').hidden = data.example !== true;
    period.textContent = formatPeriod(data.evaluation_start, data.evaluation_end);
    const sources = data.locations.map(place => place.source);
    const retrieved = Math.max(...sources.map(source => Date.parse(source.retrieved_at)));
    updated.textContent = 'Retrieved ' + formatTime(retrieved);
    const names = [...new Set(sources.map(source => source.provider))];
    if (!data.example) {
      document.querySelector('#source-label').textContent = names.join(' / ') + ' forecast';
      const credits = document.querySelector('#attribution');
      credits.append('Forecast data: ');
      names.forEach((name, index) => {
        if (index) credits.append(' and ');
        const source = sources.find(item => item.provider === name);
        if (source.provider_url) {
          const link = element('a', '', source.provider_name);
          link.href = source.provider_url;
          credits.append(link);
        } else credits.append(source.provider_name);
      });
      credits.append('.');
    }
    board.hidden = false;
    setupSelection(data.locations, setupScrolling());
    message.textContent = '';
    const checkAge = () => {
      document.querySelector('#stale-warning').hidden = !isStale(data.generated_at)
        && !sources.some(source => isStale(source.forecast_updated) || isStale(source.retrieved_at));
    };
    checkAge();
    setInterval(checkAge, 60_000);
    document.addEventListener('visibilitychange', checkAge);
  } catch (error) {
    board.hidden = true;
    document.querySelector('#navigation').hidden = true;
    period.textContent = 'Forecast period unavailable';
    updated.textContent = 'Forecast unavailable';
    message.textContent = 'The forecast is temporarily unavailable. Please check back after the next update.';
    console.error('Unable to load the snowfall grid.', error);
  } finally {
    document.querySelector('#outlook').setAttribute('aria-busy', 'false');
  }
}

loadForecast();
