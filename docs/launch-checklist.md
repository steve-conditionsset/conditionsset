# Launch acceptance

## NWS release — December 16, 2026

- [x] Publish the V2 grid with the version 3 forecast format from
  [commit 27aa8d9](https://github.com/steve-conditionsset/conditionsset/commit/27aa8d90de3d6adc2f32033ff26e5730de602e49).
  [Manual run 58](https://github.com/steve-conditionsset/conditionsset/actions/runs/49891723843)
  passed the tests, retrieved all twelve NWS forecasts and deployed to Pages.
- [x] Verify identical snapshots on [the public site](https://conditions-set.com/)
  and [Pages](https://conditionsset.pages.dev/). The first NWS snapshot covered
  December 16–22 with a latest retrieval of 1:02 PM MST on December 16.
  The first day had 12 partial totals and the following six had 72 complete totals.
- [x] Compare all 84 amounts, circle sizes and dates to the published JSON at
  1280, 390 and 320 CSS pixels. Check selection alignment, mobile date
  navigation and location-specific NWS links.
- [ ] Confirm three consecutive scheduled NWS runs without manual intervention.
  For each run, record the Actions link and check that the public dates and
  latest retrieval match the new [snapshot](https://conditions-set.com/data/forecast.json).

| Scheduled NWS run | Mountain date | Workflow link | Public retrieval time |
| --- | --- | --- | --- |
| 1 | Pending | Pending | Pending |
| 2 | Pending | Pending | Pending |
| 3 | Pending | Pending | Pending |

## Archive — original OpenWeather card release

The remaining checklist records the V1 setup and its status at the time.
For current credentials, commands and failure handling, use the
[production instructions](../README.md#production-refresh-and-recovery).

Implementation and automated tests can be verified locally. Live API and deployment
checks require existing account access. Do not mark these complete from fixture tests.

- [x] Confirm map placement of the twelve representative points (USGS topo review, October 23, 2026).
- [x] Run the **Verify one live forecast** workflow with the existing key: https://github.com/steve-conditionsset/conditionsset/actions/runs/40058968026 (success).
- [x] Review OpenWeather's public attribution instructions; required provider text, link, and official logo are included.
- [x] GitHub repository created: https://github.com/steve-conditionsset/conditionsset
- [x] Push the prepared source to the repository (`main`, implementation commit `0e7e7e0`).
- [x] Configure encrypted `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` Actions secrets.
- [x] Configure Actions variable `CLOUDFLARE_PROJECT_NAME` as `conditionsset`.
- [x] Save the existing weather key as encrypted `OPENWEATHER_API_KEY` Actions secret (entered directly by the user).
- [x] Create Cloudflare Pages Direct Upload project `conditionsset` (first deployment will target `main`).
- [x] Complete manual live refresh/deployment: https://github.com/steve-conditionsset/conditionsset/actions/runs/40059109531
- [x] Verify public site: https://conditionsset.pages.dev/
- [x] Check twelve cards, ranking, dates, last-update time, and clearing flags against JSON (current results are neutral; clearing rules also covered by fixtures).
- [x] Confirm production has no fictional-preview banner; JSON contains only documented public fields, and published assets match credential-free local source.
- [x] Confirm mobile/desktop presentation and stale warning behavior locally; verify identical frontend assets are published and the live page renders without overflow.
- [ ] Three consecutive **scheduled** daily runs succeed without intervention:

| Scheduled run | Date | Workflow URL | Published update time checked |
| --- | --- | --- | --- |
| 1 | Pending | Pending | Pending |
| 2 | Pending | Pending | Pending |
| 3 | Pending | Pending | Pending |

After these checks, Phase 1 meets the agreed reliability criterion. No additional monitoring
service or membership/payment infrastructure is required.
