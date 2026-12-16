# Conditions Set — Seven-day snowfall grid

Conditions Set displays new snowfall forecasts at twelve Mountain West locations.
A Python job writes one provider-independent snapshot. The website serves that
snapshot to every visitor without a database, server-side application or framework.

This checkout uses National Weather Service forecasts. No weather API key is
needed. Local commands do not publish anything.

## Preview actual forecasts

Use Python 3.12 or newer. On Windows, install the timezone database if needed
with `python -m pip install -r requirements.txt`.

```powershell
python -m scripts.preview --live
python -m http.server 8766 --bind 127.0.0.1 --directory .local/nws-preview
```

Open <http://127.0.0.1:8766/>. Run the first command again to refresh the data.
Select a value to inspect its coverage, forecast period, update time and source.
Use touch or the navigation arrows for more dates. With keyboard focus inside
the grid, use arrow keys, Home or End to move, Enter or Space to select and
Escape to clear.

To check only Berthoud Pass, run `python -m conditions.refresh --verify-one`.
A full `python -m conditions.refresh` writes `site/data/forecast.json` locally.

## Tests and fictional data

```powershell
python -m unittest discover -s tests -v
node --test tests/test_display.mjs
python -m scripts.preview --scenario storm
python -m http.server 8765 --bind 127.0.0.1 --directory .local/preview
```

Open <http://127.0.0.1:8765/>. The clearly labeled fictional preview can
also use `--scenario quiet` or `--scenario compare`. These commands use no
weather service and keep fictional files separate from the real preview.

## Data and daily windows

- [Location configuration](config/locations.json) defines the coordinates,
  source, order, labels, timezone and local circle thresholds for each area.
- The [NWS adapter](conditions/nws.py) looks up the grid for each coordinate,
  caches mappings for 30 days in ignored `.local/nws-points.json` and checks
  for moved or missing mappings. The cache contains no weather data.
- The [forecast processor](conditions/forecast.py) aggregates physical new snow
  into seven consecutive windows. It uses no snow-to-liquid model. Each 24-hour
  window starts at 06 UTC to preserve whole forecast blocks. Partial days have
  an asterisk. Unavailable totals display as a dash.
- Zero displays as 0, positive amounts below 1 inch as a snowflake, and larger
  amounts as rounded inches. Actual unrounded amounts determine circle sizes.
- The [version 3 format](docs/data-format.md) separates source update times
  from retrieval times. It no longer needs two-day or clearing calculations.
  A failed refresh preserves the last successful snapshot.

## Deployment — GitHub Actions + Cloudflare Pages

Repository: https://github.com/steve-conditionsset/conditionsset

The Cloudflare Pages Direct Upload project is named `conditionsset`. Credentials
are not bundled with this checkout. The steps below also document rebuilding the setup.

1. Use the GitHub repository `steve-conditionsset/conditionsset`, with default branch `main`.
   Use a private repository if you prefer; confirm your Actions allowance before enabling
   scheduled runs. Push this source, excluding the reference workbook and local state.
2. In Cloudflare, use the **Pages Direct Upload** project named `conditionsset`, with
   production branch `main`. Use **Workers & Pages → Create application → Pages →
   Direct Upload**, rather than creating a Worker or Git-integrated project.
3. Add GitHub repository Actions secrets:
   - `CLOUDFLARE_API_TOKEN`: a token with Cloudflare Pages Edit for the intended account.
   - `CLOUDFLARE_ACCOUNT_ID`: that account's identifier.
4. Add repository Actions variable `CLOUDFLARE_PROJECT_NAME` = `conditionsset`
   (or the actual available project name).
5. Run **Verify one live forecast** from the Actions tab first. This makes one Berthoud
   Pass request, validates it, and prints only its calculated result; it does not publish.
   Then run **Daily forecast and publish** manually. It runs tests,
   retrieves and validates all locations, then uses Wrangler to upload `site/`.
   This creates the first populated deployment; inspect the workflow's returned Pages URL.
6. Verify all 84 cells against the published JSON. Check the forecast period, last
   successful update, date navigation, selection, attribution and mobile layout
   on the Pages domain and the custom domain.

The schedule is `17 8 * * *` UTC, approximately 02:17 MDT / 01:17 MST. GitHub schedules
are best-effort and can be delayed. They run from the default branch. Scheduled workflows
in public repositories can be disabled after 60 days without repository activity;
GitHub's normal workflow status is sufficient for this MVP, without another monitoring service.

The deployment workflow does not run on pull requests, commit forecast updates, or deploy
fictional previews. A separate check workflow tests pushes and pull requests without secrets.
Weather API access happens only within the Python refresh job, never in site visitors' browsers.

## Limitations

Forecasts apply to representative grid areas. Actual snowfall can vary with
terrain and elevation. Conditions Set does not assess avalanche danger,
terrain suitability, resort operations or access. See [locations](docs/locations.md)
for the points and [the NWS gridpoint documentation](https://weather-gov.github.io/api/gridpoints)
for information on the underlying forecasts.

Historical V1 deployment notes in `docs/` describe the previous provider and layout.
