// Display order never follows snowfall totals. All dates are Mountain calendar dates.
export const STALE_HOURS = 36;
const TIMEZONE = 'America/Denver';
const STANDARD = [1, 2, 6, 12];
export function snowMark(inches, thresholds) {
  if (inches === null) return { size: 'missing', label: '—', description: 'Forecast unavailable' };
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

export function thresholdLegend(thresholds) {
  return thresholds.map(minimum => ({
    size: snowMark(minimum, thresholds).size,
    minimum,
  }));
}

export function formatSnow(inches) {
  if (inches === null) return 'Unavailable';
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

export function formatTime(value) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZone: TIMEZONE, timeZoneName: 'short',
  }).format(new Date(value));
}

export function coverageLabel(day) {
  if (day.coverage === 'unavailable') return 'No usable forecast period';
  const range = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', timeZone: TIMEZONE,
  }).formatRange(new Date(day.period_start), new Date(day.period_end));
  return (day.coverage === 'partial' ? 'Partial' : 'Full day') + ' · ' + range + ' MT';
}

function validInstant(value) {
  return typeof value === 'string' && /T.+(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function validDay(day, date) {
  if (day?.date !== date) return false;
  if (day.coverage === 'unavailable') {
    return day.snowfall_inches === null && day.period_start === null && day.period_end === null;
  }
  if (!Number.isFinite(day.snowfall_inches) || day.snowfall_inches < 0
      || !validInstant(day.period_start) || !validInstant(day.period_end)) return false;
  const start = Date.parse(day.period_start);
  const end = Date.parse(day.period_end);
  const boundary = Date.parse(date + 'T06:00:00Z');
  if (start < boundary || end > boundary + 86400000 || end <= start) return false;
  return day.coverage === (end - start === 86400000 ? 'complete' : 'partial');
}

function validSource(source) {
  if (!source || typeof source.provider !== 'string' || !source.provider.trim()
      || !validInstant(source.forecast_updated) || !validInstant(source.retrieved_at)) return false;
  try {
    return typeof source.provider_name === 'string' && source.provider_name.trim().length > 0
      && [source.url, source.provider_url].every(url => url === null || new URL(url).protocol === 'https:');
  } catch {
    return false;
  }
}

export function validateDataset(data) {
  if (data?.schema_version !== 3 || data.timezone !== TIMEZONE || !validInstant(data.generated_at)
      || !validDate(data.evaluation_start) || !Array.isArray(data.locations)
      || data.locations.length !== 12) {
    throw new Error('Invalid forecast.');
  }
  const first = Date.parse(data.evaluation_start + 'T00:00:00Z');
  const dates = Array.from({ length: 7 }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10));
  if (data.evaluation_end !== dates.at(-1)) throw new Error('Invalid forecast period.');
  const ids = new Set();
  for (const place of data.locations) {
    if (!place || ['id', 'name', 'short_name', 'state', 'country'].some(key =>
          typeof place[key] !== 'string' || !place[key].trim())
        || ids.has(place.id) || place.timezone !== data.timezone || !validSource(place.source)
        || !Array.isArray(place.snowfall_thresholds) || ![2, 3].includes(place.snowfall_thresholds.length)
        || place.snowfall_thresholds.some((limit, i) => limit !== STANDARD[i + 1])
        || !Array.isArray(place.daily) || place.daily.length !== 7
        || dates.some((date, i) => !validDay(place.daily[i], date))) {
      throw new Error('Incomplete forecast.');
    }
    ids.add(place.id);
  }
  // Configuration order is geographic. The 1-inch boundary separates flakes from circles.
  return { ...data, locations: data.locations.map(place => ({
    ...place, shortName: place.short_name, thresholds: [1, ...place.snowfall_thresholds],
  })) };
}
