import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatSnow, formatDate, formatPeriod, isStale, validateDataset, snowMark, sortLocations } from '../site/display.mjs';

const places = JSON.parse(readFileSync(new URL('../config/locations.json', import.meta.url)));
const ids = [
  'powder-mountain', 'little-cottonwood', 'la-sal-mountains', 'jackson-hole', 'snowy-range',
  'steamboat', 'berthoud-pass', 'crested-butte', 'wolf-creek-pass', 'taos', 'ski-santa-fe', 'ski-apache',
];
const dates = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
function dataset() {
  return { schema_version: 2, timezone: 'America/Denver', generated_at: '2026-12-30T01:00:00Z',
    evaluation_start: dates[0], evaluation_end: dates[6],
    locations: places.map(({ id, name, state }) => ({
      id, name, state, snowfall_inches: 12, signal: 'green',
      storm_start: dates[0], storm_end: dates[1], bluebird_date: dates[2],
      daily: dates.map((date, i) => ({date, snowfall_inches: i < 2 ? 6 : 0})),
    })),
  };
}

test('all twelve areas stay in fixed order through a moving storm and a dry week', () => {
  for (const snow of [0, 50]) {
    const input = places.map((place, i) => ({ ...place, snowfall_inches: snow * i })).reverse();
    const before = structuredClone(input);
    assert.deepEqual(sortLocations(input).map(place => place.id), ids);
    assert.deepEqual(input, before);
  }
});

test('identical amounts depend on local thresholds for exactly three areas', () => {
  for (const place of sortLocations(places)) {
    const local = ['la-sal-mountains', 'ski-santa-fe', 'ski-apache'].includes(place.id);
    const marks = [1, 2, 6, 12].map(total => snowMark(total, place.thresholds));
    assert.deepEqual(marks.map(mark => mark.size), local
      ? ['small', 'medium', 'large', 'large'] : ['extra-small', 'small', 'medium', 'large']);
    assert.deepEqual(marks.map(mark => mark.label), ['1', '2', '6', '12']);
    assert.equal(marks[3].description, local ? 'Large from 6″' : 'Large from 12″');
  }
});

test('zero, traces and rounding near thresholds stay distinct', () => {
  const areas = sortLocations(places);
  for (const { thresholds } of areas) {
    assert.equal(snowMark(0, thresholds).label, '0');
    for (const amount of [0.001, 0.5, 0.999]) assert.equal(snowMark(amount, thresholds).label, '❄');
    for (const boundary of thresholds) {
      const lower = snowMark(boundary - 0.001, thresholds);
      const upper = snowMark(boundary, thresholds);
      assert.notEqual(lower.size, upper.size);
      if (boundary > 1) assert.equal(lower.label, upper.label);
    }
  }
});

test('detail keeps tenths and small amounts', () => {
  assert.equal(formatSnow(0), '0″');
  assert.equal(formatSnow(0.05), '<0.1″');
  assert.equal(formatSnow(0.99), '0.99″');
  assert.equal(formatSnow(1.9999), '<2″');
  assert.equal(formatSnow(5.99), '5.99″');
  assert.equal(formatSnow(11.99), '11.99″');
  assert.equal(formatSnow(2), '2″');
  assert.equal(formatSnow(6.1), '6.1″');
  assert.equal(formatSnow(8.34), '8.3″');
});

test('calendar dates stay on their Mountain date across DST', () => {
  assert.equal(formatDate('2026-03-08'), 'Sun, Mar 8');
  assert.equal(formatDate('2026-11-01'), 'Sun, Nov 1');
});

test('period includes both years and only one shared month when applicable', () => {
  assert.match(formatPeriod(dates[0], dates[6]), /Dec 29, 2026.*Jan 4, 2027/);
  assert.match(formatPeriod('2026-10-31', '2026-11-06'), /Oct 31.*Nov 6, 2026/);
  assert.match(formatPeriod('2026-11-02', '2026-11-08'), /Nov 2.*8, 2026/);
});

test('stale warning starts only after 36 hours', () => {
  const generated = '2026-10-23T08:17:00+00:00';
  const exact = Date.parse(generated) + 36 * 60 * 60 * 1000;
  assert.equal(isStale(generated, exact), false);
  assert.equal(isStale(generated, exact + 1), true);
});

test('validated V2 includes all areas, dates and measured zeros', () => {
  const valid = validateDataset(dataset());
  assert.deepEqual(valid.locations.map(place => place.id), ids);
  for (const place of valid.locations) {
    assert.deepEqual(place.daily.map(day => day.date), dates);
    assert.equal(place.daily[3].snowfall_inches, 0);
  }
});

test('old schema, missing or duplicated days, incorrect areas and invalid forecasts are rejected', () => {
  for (const input of [null, {}, {schema_version: 2}, {locations: []}]) {
    assert.throws(() => validateDataset(input));
  }
  for (const edit of [
    d => d.schema_version = 1, d => d.locations.pop(), d => d.locations[1] = d.locations[0],
    d => d.locations[0].state = 'WY', d => d.locations[0].id = 'extra',
    d => d.evaluation_end = dates[5], d => d.locations[3].daily.pop(),
    d => d.locations[0].daily[2].date = dates[1], d => d.locations[0].daily[2] = null,
    d => delete d.locations[4].daily, d => d.locations[7].daily.reverse(),
  ]) {
    const input = dataset();
    edit(input);
    assert.throws(() => validateDataset(input));
  }
  for (const bad of [null, undefined, -1, '1', false, NaN, Infinity]) {
    const input = dataset();
    input.locations[0].daily[3].snowfall_inches = bad;
    assert.throws(() => validateDataset(input));
  }
  for (const edit of [{signal: 'red'}, {snowfall_inches: -1}, {snowfall_inches: null},
                      {storm_start: '2026-02-31'}, {bluebird_date: undefined}]) {
    const data = dataset();
    Object.assign(data.locations[0], edit);
    assert.throws(() => validateDataset(data));
  }
});
