# Sailing Forecast Builder

This project is the start of a professional sailing weather forecast generator.
The first slice fetches Open-Meteo forecast data, converts it into race-window
sailing terms, and renders a text briefing with wind ranges, gust/lull behavior,
meteorological reasoning, local effects, confidence, and sea state.

## Run

Static GitHub Pages build on the `html-only-github-pages` branch:

```powershell
cd web
python -m http.server 8008
```

Then open:

```text
http://127.0.0.1:8008
```

This branch can be published from the `web/` folder by configuring GitHub Pages
to deploy from the branch root folder that contains `index.html`, or by copying
the `web/` contents to a Pages publishing root. The static build fetches
Open-Meteo directly from the browser, so no Python server is required. The browser also samples terrain and OSM roughness for the interpreted briefing.
Persistent Python caches, local file output, PDF export, and report verification
remain features of the full local/server build.

Live Open-Meteo forecast:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18
```

Printable HTML report:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --output-html reports/solent_2026-06-12.html
```

Printable HTML and PDF report:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --output-html reports/solent_2026-06-12.html --output-pdf reports/solent_2026-06-12.pdf
```

PDF export uses Playwright. Install it with `pip install playwright` and then run
`python -m playwright install chromium`.

Event, race area, and model comparison:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --event "Training Day" --team VAYU --issue-time "0800 local" --race-area "Race area" --race-radius-nm 2.5 --compare-models gfs_seamless,ecmwf_ifs025,ukmo_seamless --output-html reports/solent_models.html
```

Forecast-area map view options:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --area-map-mode barbs --output-html reports/solent_barbs.html
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --area-map-mode streamlines --output-html reports/solent_streamlines.html
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --area-grid-size 21 --output-html reports/solent_dense_grid.html
```

Multi-day point forecast:

```powershell
python main.py --venue-name "Solent Test" --latitude 50.8 --longitude -1.1 --date 2026-06-12 --start-hour 10 --end-hour 18 --forecast-days 5 --output-html reports/solent_5day.html
```

Verify a generated report:

```powershell
python main.py --verify-html reports/solent_models.html
```

Start the local web UI:

```powershell
python main.py
```

`python main.py --serve` also works, and `--host` / `--port` can be used to change the server address.

Then open:

```text
http://127.0.0.1:8000
```

Available command options:

```powershell
python main.py --help
```

## Current Capability

- Custom venue selection by latitude/longitude from the CLI.
- Custom venue selection by clicking or dragging a marker on the Leaflet map.
- Live Open-Meteo data only; no offline/sample forecast mode.
- Event metadata in text and HTML reports.
- Configurable race-area name and radius.
- Provisional local-effects notes for custom venues until shoreline/topography rules are configured.
- Open-Meteo weather and marine API calls.
- Primary Open-Meteo model selection.
- Multi-model summary when requested and available from Open-Meteo.
- Expanded Open-Meteo model catalog covering the documented forecast model list.
- Windy Point Forecast model metadata for future API-key integration.
- Surface wind, gusts, 925 hPa gradient, cloud, boundary layer, CAPE, temperature,
  waves, SST, and current ingestion where available.
- Derived sea-breeze diagnostics using air-SST contrast, cloud trend, solar
  radiation, pressure tendency, race-area pressure spread, and boundary-layer
  mixing.
- Hourly TWD/TWS ranges with gust and lull estimates.
- First-pass detection of thermal bends, cloud-modulated flow, patchy light air,
  gradient-dominant days, and confidence.
- Text forecast output suitable for reviewing the analysis logic.
- Printable HTML report with briefing panels, an hourly table, and inline SVG plots.
- Static HTML report verification for print CSS, core sections, tables, and plots.
- Local web UI with a Leaflet venue map, OpenSeaMap seamarks enabled by default,
  map-click venue selection, race-area circles, primary model selection,
  1- to 5-day forecast selection, multi-model comparison selection,
  navigation-map wind overlays, report preview, and print-to-PDF workflow.
- Observation capture to `data/observations.csv` for future model-bias tracking.
- Open-Meteo 9x9 area-grid sampling around the selected race area.
- EU-DEM terrain scan for European venues via Open Topo Data `eudem25m`, with
  cached elevation lookups and advisory terrain notes in local effects.
- OpenStreetMap wooded and built-up landuse scan via Overpass API, with cached
  5 nm / 10 nm ring and compass-sector surface roughness notes.
- Generated 11:00, 13:00, 15:00 and 17:00 forecast-area wind maps for every selected forecast day in both Python and browser reports, with selectable
  10 m wind barbs or streamlines, gust coloring, cloud shading, and pressure labels.
- Configurable forecast-area sampling grids: 9x9, 15x15, or 21x21 points. Higher
  settings are slower but show more local structure from the source model grid.
- Forecast API returns the same local wind maps as JSON objects so the web UI can
  plot the selected time directly on the Leaflet navigation map. Area wind maps
  remain scoped to the selected start date, while tables, charts, and outlook
  sections use the full selected forecast length.
- 925 hPa wind table for 11:00, 13:00, 15:00 and 17:00 local time.
- If the selected high-resolution primary model does not provide 925 hPa winds,
  the report fills those pressure-level winds from ECMWF IFS 0.25 while keeping
  the selected model as the primary surface forecast.
- ECMWF IFS Skew-T / log-P plot in HTML/PDF reports, with temperature, dew point,
  wind barbs, dry/moist adiabats, mixing-ratio lines, lifted-parcel trace and LCL.
  Profiles extend to 100 hPa. Surface pressure/temperature/humidity anchor the
  parcel and exclude underground levels; missing surface data falls back to the
  lowest valid model level. Browser reports offer hourly selection and SVG download.
- Sounding interpretation adds approximate cloud-base guidance, resolved low-level
  inversions and wind changes to the Meteorology briefing and beneath each plot.
  This is deterministic analysis, not a ChatGPT/API call. Parcel ascent uses the
  Bolton LCL approximation and liquid-water pseudoadiabats without entrainment.
  Sparse pressure levels can miss thin layers; no CAPE/CIN or storm severity is
  diagnosed. The Python report uses the race-window midpoint sounding; browser
  reports retain hourly soundings across the requested days. Python reports also
  include 09:00, 12:00, 15:00 and 17:00 evolution snapshots across the selected days,
  fetched in one sounding request, plus the race-window midpoint plot.
- Thermodynamic verification: `python -m unittest discover -s tests -v` (Node.js
  is needed for the browser/Python parity check). Moist lapse is checked against
  the [published MetPy example](https://unidata.github.io/MetPy/latest/api/generated/metpy.calc.moist_lapse.html).

## Terrain Data

European terrain notes use the Open Topo Data public API endpoint
`https://api.opentopodata.org/v1/eudem25m`. The scan queries a 21x21 DEM box grid
with a 10 nm half-width around the forecast point. Results are cached in
`data/elevation_cache.json` to avoid repeated calls. The public API is best used
for lightweight enrichment only: requests are batched, `null` elevations near
coasts and offshore race areas are tolerated, and the generated notes should be
treated as advisory local-effect prompts rather than deterministic wind
corrections.

Wooded and built-up surface notes use OpenStreetMap feature tags queried through
Overpass API. The classifier looks for wooded tags such as `natural=wood` and
`landuse=forest`, plus built-up landuse tags such as `residential`,
`commercial`, `industrial`, `retail`, and `construction`. Results are cached in
`data/osm_geography_cache.json`. Individual building footprints are deliberately
not queried because they can produce very large results in towns and cities.

## Next Build Step

The next step should be improving the data quality and report polish:

- Store forecast snapshots alongside observations, then calculate model bias by
  venue, race area, model, wind sector, and time of day.
- Add real browser PDF export checks when a browser automation dependency is available.
- Add more venue profiles and tune sector rules from real forecast/observation examples.
- Add editable custom venues and race areas from the UI.
- Add a Windy API key setting and Windy Point Forecast adapter so Windy-supported
  models can be used as real forecast sources, not just catalog metadata.
- Add higher-resolution and time-stepped area maps, with controls for map time,
  grid size, and map variable.

## Model Catalog

Selectable Open-Meteo model IDs currently exposed in the UI:

- `auto_highest_resolution` (default; resolves to the highest-resolution available explicit model)
- `best_match`
- `ecmwf_ifs`
- `ecmwf_ifs025`
- `ecmwf_aifs025_single`
- `cma_grapes_global`
- `gfs_seamless`
- `gfs_global`
- `ncep_rrfs_north_america`
- `ncep_rrfs_conus`
- `gfs_hrrr`
- `ncep_nbm_conus`
- `ncep_aigfs025`
- `ncep_hgefs025_ensemble_mean`
- `jma_seamless`
- `jma_msm`
- `jma_gsm`
- `icon_seamless`
- `icon_global`
- `icon_eu`
- `icon_d2`
- `dwd_icon_global_native`
- `dwd_aicon_global_native`
- `dwd_icon_eu_native`
- `dwd_icon_d2_native`
- `dwd_icon_d2_ruc_native`
- `gem_seamless`
- `gem_global`
- `gem_regional`
- `gem_hrdps_continental`
- `gem_hrdps_west`
- `meteofrance_seamless`
- `meteofrance_arpege_world`
- `meteofrance_arpege_europe`
- `meteofrance_arome_france`
- `meteofrance_arome_france_hd`
- `italia_meteo_arpae_icon_2i`
- `metno_seamless`
- `metno_nordic`
- `knmi_seamless`
- `knmi_harmonie_arome_europe`
- `knmi_harmonie_arome_netherlands`
- `dmi_seamless`
- `dmi_harmonie_arome_europe`
- `ukmo_seamless`
- `ukmo_global_deterministic_10km`
- `ukmo_uk_deterministic_2km`
- `meteoswiss_icon_seamless`
- `meteoswiss_icon_ch1`
- `meteoswiss_icon_ch2`
- `geosphere_seamless`
- `geosphere_claef_austria`
- `chmi_aladin_seamless`
- `chmi_aladin_central_europe_2km`
- `chmi_aladin_cz_1km`

Catalogue reviewed on 27 November 2026 against the [Open-Meteo forecast documentation](https://open-meteo.com/en/docs). Discontinued BOM ACCESS, KMA, NAM and GeoSphere AROME models and the legacy GraphCast option have been removed. HRRR remains available while Open-Meteo transitions to RRFS; prefer RRFS for new forecasts. Legacy ICON IDs remain available alongside the native-grid models.

## UKMO soundings and sailing diagnostics

Choose **Skew-T sounding model** independently of the surface model. Options are
ECMWF IFS 0.25, UKMO UKV 2 km, UKMO Global 10 km, and UKMO Seamless. Auto follows
an explicitly resolved UKMO primary model and otherwise uses ECMWF. CLI example:

```powershell
python main.py --latitude 50.69 --longitude -1.98 --date 2026-11-27 --profile-model ukmo_uk_deterministic_2km --output-html reports/forecast.html
```

Use your saved venue key (`python main.py --help`) or coordinates as usual.
UKV covers UK/Ireland and has about two days of forecast; Global supports longer
lead times. Seamless combines UKV and Global, so changes across time may include
changes in the source model. Missing profiles are reported, without relabelling
an ECMWF fallback as UKMO. UKMO data and derived products carry
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); see the
[Open-Meteo UKMO documentation](https://open-meteo.com/en/docs/ukmo-api).

The sounding interpretation and evolution table include TCON/CCL, approximate
LCL, sampled 500?300 hPa humidity, low-level inversions and vector wind changes.
Where model marine data exists at the matching time, the air-minus-water
comparison is a surface-stability proxy. Shallow harbour temperature can differ
from the model sea temperature; no fixed historical water temperature is assumed.

Richardson diagnostics use virtual potential temperature and vector wind shear
across adjacent pressure levels below 2 km. These are **finite-layer estimates**,
not resolved gradient Richardson numbers at 10, 50 or 100 m. Surface 2 m
thermodynamics/10 m winds are excluded from this calculation because the fields
are not co-located. Missing humidity/heights and zero shear leave Ri unavailable.
Negative values suggest buoyant instability; 0?0.25 can favour shear instability,
but these thresholds do not establish observed turbulence or gust magnitudes.

No automatic harbour wind uplift, offshore retention factor, gust?shift
correlation, rainfall change or craft suitability is inferred from CCL or Ri.
Those require additional observations, terrain/fetch context or calibrated rules.

### GitHub Pages sounding engine

`web/app.js` embeds the sounding engine, so Pages does not need to load a
separate `sounding.js` script. Deploy `web/index.html` and `web/app.js` together
with the existing site assets. Older cached HTML that still loads the standalone
script is also supported by the bundled engine.

When changing `web/sounding.js`, regenerate the embedded copy with
`python tools/build_web.py`. Verify it with `python tools/build_web.py --check`.

## Evidence-led forecast reasoning (web interface)

The GitHub Pages and local web UI now put an **Interpreted sailing forecast**
ahead of the model baseline. The same JavaScript engine runs in both paths; the
local endpoint supplies its raw forecast/sounding context. No external AI service
or secret key is required. Standalone Python CLI text/HTML output retains the
model/sounding briefing; the added interpreted layer runs in the web interface.

The briefing compares same-day sounding evolution with surface pressure, wind
and precipitation tendencies. It identifies weakening resolved inversions, CCL
changes and upper-level drying. A possible frontal approach needs a pressure
fall of at least 1.5 hPa per three hours plus a surface wind turn of 25 degrees
or a precipitation increase of 0.2 mm/h. These are transparent heuristic flags,
not a front detection model; upper drying alone cannot trigger the front flag.

The browser requests 81 elevations (origin plus 16 bearings at 0.5/1/2/4/6 nm)
from the Copernicus GLO-90 DEM via Open-Meteo, and approximate island, woodland
and built-up feature centres from OpenStreetMap/Overpass. It compares these with
the wind-from direction in a +/-35 degree cone. Missing services produce explicit
limitations rather than a false assertion of clear fetch. This is not a resolved
wake simulation and does not measure recovery fetch or represent every obstacle.

Under **Local forecast reasoning**, optionally enter a genuinely exposed
reference location 1?50 km away and confirm its exposure. The reference uses the
same model, valid time, timezone and wind units as the local forecast. A measured
water-temperature override is also available; otherwise model sea temperature is
used and may be unrepresentative of a shallow harbour.

A conditional wind-recovery scenario needs all of: a distinct verified model
cell; reference wind at least 3 kt stronger and within 30 degrees of local flow;
a sounding from the same model within 90 minutes; at least 5 kt of low-level
momentum surplus; a resolved layer Ri below 0.25; no resolved inversion >=1 C;
air-minus-water <=1.5 C; terrain coverage; and no model speed disagreement >6 kt.
The scenario adds 25?50% of the reference deficit to the working range's upper
bound, capped at 4 kt and 25% of the aloft surplus. Mapped shelter or missing OSM
features reduces recovery to 25%. These coefficients are **uncalibrated**; this
is a planning scenario with low confidence, not a trained correction. The model
baseline remains inside the range. The gust bound uses the modelled local and,
only for an accepted scenario, reference gusts. No gust magnitude is inferred
from CCL alone. All adjustment evidence and blocking conditions are shown hourly.

After editing either `web/sounding.js` or `web/reasoning.js`, run
`python tools/build_web.py`. Deploy the rebuilt `web/app.js` and updated
`web/index.html` with the existing site assets. Both engines are embedded, so the
static deployment does not need extra script requests. Test the reasoning with
`node tests/test_reasoning.js` and `node tests/test_reasoning_integration.js`; run `python -m unittest discover -s tests -v`
for integration and sounding checks. `reports/reasoning_demo.html` is synthetic.

### Plain-language weather story

The report now opens with a sounding-led explanation, before comparing the 10 m
model winds: what red/blue/purple lines mean; how a rising pocket of air cools;
how a warm lid holds back mixing; whether faster air aloft could reach the water;
thermal and water-temperature effects; terrain wakes; and qualified frontal
signals. A morning/midday/afternoon table summarises the change where comparable
soundings exist. Missing profiles or water/terrain data are stated explicitly.

The original model report and numerical calculation detail are expandable, so
the main reading does not require understanding Ri or pressure coordinates.
The numerical rules and wind adjustments are unchanged. The explanations are
based on [NOAA's Skew-T guide](https://www.noaa.gov/jetstream/upperair/skew-t-plots)
and [parcel theory](https://www.noaa.gov/jetstream/upperair/parcel-theory).

`web/forecast_story.js` is the narrative source. Regenerate `web/app.js` with
`python tools/build_web.py` after changing it. The single bundled app still runs
on GitHub Pages without an AI service or additional script dependencies.

Test the narrative with `node tests/test_forecast_story.js`.


Browser geography options and the recommended static venue-pack approach are documented in [BROWSER_GEOGRAPHY.md](BROWSER_GEOGRAPHY.md). Original model data appears before Skew-T plots and interpretation; sounding commentary is kept out of Meteorology.

Browser geography now supports an independent course centre, full shoreline/island/woodland geometry, upwind ray intersections, and imported local venue packs with optional terrain grids. Use **Course location and geography** in the form. Live OSM coverage remains provisional; complete water-fetch calculations require a verified local water mask. See [the pack format and preparation instructions](BROWSER_GEOGRAPHY.md). No server or private API key is required.


Synoptic charts default to `auto` in the browser and Python CLI. They follow the selected start date, number of days and start hour, using the forecast API timezone (including daylight saving). Each day displays the closest loadable Met Office chart within 12 hours, with its actual UTC valid time, chart run and offset from the requested start. The selector checks dated image URLs from the [Met Office public chart page](https://weather.metoffice.gov.uk/maps-and-charts/surface-pressure), tries earlier runs when a newer run is unpublished, and does not replace missing dates with the latest analysis. Charts cover the North Atlantic and Europe; dates beyond available runs, historical dates and service failures are shown as unavailable.

Leave the Synoptic chart input as `auto`, enter a custom chart URL to override matching, or clear it to omit charts. CLI equivalents are `--synoptic-chart-url auto`, a URL, or an empty string. Automatic selection is embedded in Python-generated HTML and runs when the report opens online; no server or private API key is required. Selection candidates are pinned to report-generation time. Chart image availability can change later, so saved HTML still needs online access; this is not a permanent image archive. Use Print Report after the chart status resolves; the browser print action waits for automatic selection before collecting images.
