// Display order never follows snowfall totals. All dates are Mountain calendar dates.
export const STALE_HOURS = 36;
const TIMEZONE = 'America/Denver';
const STANDARD = [1, 2, 6, 12];
const LOCAL = [1, 2, 6];
const AREAS = [
  ['powder-mountain', 'UT', 'Powder Mtn'],
  ['little-cottonwood', 'UT', 'Little Cottonwood'],
  ['la-sal-mountains', 'UT', 'La Sals', LOCAL],
  ['jackson-hole', 'WY', 'Tetons'],
  ['snowy-range', 'WY', 'Snowy Range'],
  ['steamboat', 'CO', 'Steamboat'],
  ['berthoud-pass', 'CO', 'Berthoud Pass'],
  ['crested-butte', 'CO', 'Crested Butte'],
  ['wolf-creek-pass', 'CO', 'Wolf Creek'],
  ['taos', 'NM', 'Taos'],
  ['ski-santa-fe', 'NM', 'Santa Fe', LOCAL],
  ['ski-apache', 'NM', 'Ski Apache', LOCAL],
];

export function sortLocations(locations) {
  const byId = new Map(locations.map(place => [place.id, place]));
  return AREAS.map(([id, state, shortName, thresholds = STANDARD]) => {
    const place = byId.get(id);
    if (place?.state !== state) throw new Error('Expected forecast area missing.');
    return { ...place, shortName, thresholds };
  });
}

export function snowMark(inches, thresholds) {
  if (inches === 0) return { size: 'zero', label: '0', description: 'No snow' };
  if (inches < 1) return { size: 'trace', label: '❄', description: 'Under 1″' };
  // Work backwards from the largest category. The local scale starts at small.
  const index = thresholds.findLastIndex(minimum => inches >= minimum);
  const size = ['large', 'medium', 'small', 'extra small'][thresholds.length - 1 - index];
  return {
    size: size.replace(' ', '-'),
    label: String(Math.round(inches)),
    description: size[0].toUpperCase() + size.slice(1) + ' from ' + thresholds[index] + '″',
  };
}

export function formatSnow(inches) {
  if (inches > 0 && inches < 0.1) return '<0.1″';
  const rounded = Number(inches.toFixed(1));
  // Preserve the distinction between a near miss and a threshold in the detail strip.
  if (rounded > inches && STANDARD.includes(rounded)) {
    const precise = Number(inches.toFixed(2));
    return precise < rounded ? `${precise}″` : `<${rounded}″`;
  }
  return `${rounded}″`;
}

export function formatDate(date, options = { weekday: 'short', month: 'short', day: 'numeric' }) {
  // Noon UTC keeps a calendar date on the same day in Mountain time.
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: TIMEZONE })
    .format(new Date(`${date}T12:00:00Z`));
}

export function formatPeriod(start, end) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: TIMEZONE,
  }).formatRange(new Date(start + 'T12:00:00Z'), new Date(end + 'T12:00:00Z'));
}

export function isStale(generatedAt, now = Date.now()) {
  return now - Date.parse(generatedAt) > STALE_HOURS * 60 * 60 * 1000;
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T12:00:00Z`))
    && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}

function validSnow(value) {
  return Number.isFinite(value) && value >= 0;
}

export function validateDataset(data) {
  if (data?.schema_version !== 2 || data.timezone !== TIMEZONE
      || typeof data.generated_at !== 'string' || !Number.isFinite(Date.parse(data.generated_at))
      || !validDate(data.evaluation_start) || !Array.isArray(data.locations)
      || data.locations.length !== AREAS.length) {
    throw new Error('Invalid forecast.');
  }
  // Use UTC only for arithmetic on date labels, never as a local midnight instant.
  const day = new Date(data.evaluation_start + 'T00:00:00Z');
  const dates = Array.from({ length: 7 }, () => {
    const date = day.toISOString().slice(0, 10);
    day.setUTCDate(day.getUTCDate() + 1);
    return date;
  });
  if (data.evaluation_end !== dates.at(-1)) throw new Error('Invalid forecast period.');
  for (const place of data.locations) {
    if (!place || typeof place.name !== 'string' || !place.name.trim()
        || !validSnow(place.snowfall_inches) || !['green', 'yellow', 'neutral'].includes(place.signal)
        || !validDate(place.storm_start) || !validDate(place.storm_end)
        || (place.bluebird_date !== null && !validDate(place.bluebird_date))
        || !Array.isArray(place.daily) || place.daily.length !== 7
        || dates.some((date, i) => place.daily[i]?.date !== date || !validSnow(place.daily[i].snowfall_inches))) {
      throw new Error('Incomplete forecast.');
    }
  }
  return { ...data, locations: sortLocations(data.locations) };
}
