# Conditions Set — Seven-day snowfall grid

[Conditions Set](https://conditions-set.com/) helps people find a place and date
worth a closer look. The live grid compares forecast **new snowfall in inches**
at twelve [Mountain West locations](docs/locations.md) using the National Weather
Service (NWS). It covers the Mountain date of the refresh and the next six dates.

The V2 grid reads a [version 3 forecast snapshot](docs/data-format.md).
A scheduled Python job retrieves the forecasts and publishes one static site to
Cloudflare Pages. Visitors read the same [forecast JSON](https://conditions-set.com/data/forecast.json).
Their visits add no weather API requests. No weather API key, database or application
server is required.

## Reading the grid

Rows stay in geographic order across Utah, Wyoming, Colorado and New Mexico.
Read down a date to compare places or across a row to follow a storm. On narrow
screens, swipe or use the arrows to move every row together. Location names
and date headers stay visible. Select a cell to highlight its row and column
and see the amount, local threshold, exact hours, NWS update time and source link.

| Mark | Meaning |
| --- | --- |
| `0` | No new snow forecast during the covered hours |
| Snowflake | More than zero and less than one inch |
| Numbered circle | Rounded inches, sized using the unrounded amount |
| Asterisk | Partial coverage. It appears on the date when all locations are partial, otherwise on individual amounts. |
| Dash | No usable total for the date |

A 6-inch forecast earns a large circle at La Sal Mountains, Ski Santa Fe and
Ski Apache, and a medium one at the other nine locations. The local scale
changes only the circle size. The grid replaces the ranked two-day cards,
traffic-light signals and clearing flags.

Each 24-hour window begins at 06:00 UTC so six-hour NWS totals stay intact.
In Mountain Standard Time it runs from 11 PM the previous night to 11 PM on
the date shown. During daylight saving time it runs midnight to midnight.
On clock-change weekends, check the displayed start and end times. A partial
day counts only the continuous hours available, some of which may have passed.

## How the provider adapters work

1. [Location configuration](config/locations.json) sets each point, label,
   timezone, row order, circle thresholds and `weather_provider`. The
   [refresh job](conditions/refresh.py) selects the registered adapter for that row.
2. The [NWS adapter](conditions/nws.py) resolves coordinates through `/points`
   and follows `forecastGridData`. It caches only the coordinate mappings for
   up to 30 days in `.local/nws-points.json`. A changed point, a changed timezone
   or an expired or missing grid link triggers a fresh lookup. Every run fetches
   the forecasts again.
3. The adapter reads [NWS grid data](https://weather-gov.github.io/api/gridpoints)
   from `snowfallAmount` and preserves each interval’s timing and
   [new snow depth](https://digital.weather.gov/staticpages/definitions.php)
   in millimeters. Conditions Set uses no liquid-to-snow ratio or change in
   snow depth on the ground.
4. The [shared processor](conditions/forecast.py) checks intervals, adds new
   snow for each window and divides by 25.4 once. An internal gap or a positive
   amount that would need to be split across a boundary gives an unavailable
   total. The [browser](site/app.mjs) renders the common snapshot independently
   of each provider’s API format.

**Adding a source.** NWS is the only active adapter. A new adapter implements
`fetch(location)` and returns a `SourceForecast` with attribution, update and
retrieval times, and a list of `SnowInterval` records. Each record carries
timezone-aware boundaries and new snow in millimeters, or `None` for unknown.
Verify the source’s units and time periods, register its factory in `PROVIDERS`,
and select it in the location configuration. Test real examples, missing data,
overlaps and day boundaries against the [shared format](docs/data-format.md)
before deploying. There is no automatic fallback to OpenWeather.

## Preview and test locally

Run from the repository root with Python 3.12 and Node.js 22. On Windows,
install timezone data with `python -m pip install -r requirements.txt`.
These commands do not publish.

### Real NWS forecasts

```powershell
python -m scripts.preview --live
python -m http.server 8766 --bind 127.0.0.1 --directory .local/nws-preview
```

Open <http://127.0.0.1:8766/>. Rerun the first command to update the snapshot.
For a single live check, `python -m conditions.refresh --verify-one` prints the
Berthoud Pass forecast without replacing the site data. A full
`python -m conditions.refresh` writes the ignored `site/data/forecast.json`.

### Offline tests and fictional forecasts

```powershell
python -m unittest discover -s tests -v
node --test tests/test_display.mjs
python -m scripts.preview --scenario storm
python -m http.server 8765 --bind 127.0.0.1 --directory .local/preview
```

Open <http://127.0.0.1:8765/>. Use `--scenario quiet` for a quiet week or
`--scenario compare` for identical amounts across both local scales. Each
fictional preview has a visible label and a separate folder from the live data.
With focus in the grid, use arrow keys, Home or End to move, Enter or Space to
select, and Escape to clear the selection.

## Production refresh and recovery

[Forecast and publish](.github/workflows/refresh.yml) is scheduled on `main`
every six hours at 05:00, 11:00, 17:00 and 23:00 UTC. The targets use
Mountain Standard Time. An exact six-hour delay moves each run to the next
slot and preserves the same four clock times.

| Mountain time | Scheduled starts |
| --- | --- |
| MST | 4 AM, 10 AM, 4 PM, 10 PM |
| MDT | 5 AM, 11 AM, 5 PM, 11 PM |

GitHub may delay or skip runs. With cached grid mappings, four successful
runs request 48 forecasts per day before retries. The schedule leaves
the seven daily snowfall windows unchanged.

NWS updates its forecasts independently. The header shows the latest retrieval
and each selected cell shows its source update. The browser checks for data
older than 36 hours on load, every minute and when the tab changes visibility.

- [Push and pull request checks](.github/workflows/check.yml) run the tests.
  Publishing is a separate scheduled or manual action.
- [Verify one live forecast](.github/workflows/verify-one.yml) checks Berthoud
  Pass without publishing. To release, run **Forecast and publish** from
  `main`. It runs tests, validates all twelve forecasts and uploads `site/`
  to the `conditionsset` Cloudflare Pages Direct Upload project using Wrangler.
- GitHub Actions needs the secrets `CLOUDFLARE_API_TOKEN` (Pages Edit for the
  intended account) and `CLOUDFLARE_ACCOUNT_ID`, plus the repository variable
  `CLOUDFLARE_PROJECT_NAME` set to `conditionsset`.
- If retrieval or validation fails, the previous publication stays live. This
  includes invalid units, overlapping intervals or any location with no complete
  day. Inspect the failed step, resolve the cause and rerun the workflow. Check
  the public dates, retrieval time and cells against the [launch checklist](docs/launch-checklist.md).

## Scope

These forecasts represent selected mountain points. Actual snowfall varies by
terrain and elevation. Conditions Set does not assess skiing safety, snowpack
stability, access or resort operations. Avalanche information, observed snow
depth and mapping remain outside the live grid.
