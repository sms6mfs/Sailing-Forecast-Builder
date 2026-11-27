from __future__ import annotations

from dataclasses import replace, asdict

from sailing_forecast.analysis import analyze_forecast
from sailing_forecast.model_catalog import AUTO_PRIMARY_MODEL, HIGHEST_RESOLUTION_MODEL_ORDER
from sailing_forecast.models import AreaForecastMap, AreaForecastPoint, EventMetadata, ForecastHour, ForecastProfile, GeographySectorImpact, ModelForecastRun, RaceArea, SailingForecast, Venue, VenueGeographyProfile
from sailing_forecast.open_meteo import OpenMeteoClient, summarize_model_runs
from sailing_forecast.osm_geography import build_osm_geography_profile
from sailing_forecast.render_html import render_forecast_html
from sailing_forecast.render_text import render_forecast_text
from sailing_forecast.topography import build_terrain_profile
from sailing_forecast.venues import VENUES


AREA_MAP_HOURS = [11, 13, 15, 17]
PRESSURE_LEVEL_WIND_MODEL = "ecmwf_ifs025"
BOUNDARY_LAYER_MODEL = "gfs_seamless"
PROFILE_MODEL = "ecmwf_ifs025"
PROFILE_MODELS = (PROFILE_MODEL, "ukmo_uk_deterministic_2km", "ukmo_global_deterministic_10km", "ukmo_seamless")


def resolve_profile_model(requested: str, primary: str) -> str:
    if requested == "auto":
        return primary if primary.startswith("ukmo_") else PROFILE_MODEL
    if requested not in PROFILE_MODELS:
        raise ValueError("Unsupported sounding model")
    return requested

DEFAULT_AREA_GRID_SIZE = 15
AUTO_AREA_GRID_SIZE = "auto"
BASE_AREA_GRID_RADIUS_NM = 2.0
MAX_AREA_GRID_SIZE = 41
DEFAULT_FORECAST_DAYS = 1


def build_forecast(
    venue_key: str,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    event: EventMetadata | None = None,
    race_area_name: str | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> SailingForecast:
    if venue_key not in VENUES:
        raise ValueError("Unknown saved venue. Use a custom venue with latitude and longitude.")
    venue = VENUES[venue_key]
    return build_forecast_for_venue(
        venue=venue,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )


def build_forecast_for_venue(
    venue: Venue,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    event: EventMetadata | None = None,
    race_area_name: str | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> SailingForecast:
    race_area = find_race_area(venue.race_areas, race_area_name)
    weather_venue = replace(venue, latitude=race_area.latitude, longitude=race_area.longitude) if race_area else venue
    client = OpenMeteoClient()
    requested_model = normalize_primary_model(model)
    normalized_forecast_days = normalize_forecast_days(forecast_days)
    resolved_model, hours = fetch_primary_forecast(client, weather_venue, forecast_date, requested_model, normalized_forecast_days, race_area)
    hours, pressure_level_note = fill_missing_925hpa_winds(
        client=client,
        venue=weather_venue,
        forecast_date=forecast_date,
        hours=hours,
        primary_model=resolved_model,
        forecast_days=normalized_forecast_days,
    )
    hours, boundary_layer_note = fill_missing_boundary_layer(
        client=client,
        venue=weather_venue,
        forecast_date=forecast_date,
        hours=hours,
        primary_model=resolved_model,
        forecast_days=normalized_forecast_days,
    )
    area_points = []
    area_map_time = None
    area_maps = []
    area_map_note = None
    normalized_grid_size = normalize_area_grid_size(area_grid_size, race_area.radius_nm if race_area else None)
    if race_area:
        try:
            area_maps = client.fetch_area_maps(
                race_area=race_area,
                forecast_date=forecast_date,
                target_hours=AREA_MAP_HOURS,
                forecast_days=normalized_forecast_days,
                model=resolved_model,
                grid_size=normalized_grid_size,
            )
            target_hour = 13
            midpoint_map = next((m for m in area_maps if m.hour == target_hour and m.date == forecast_date), None)
            area_map_time = midpoint_map.time_label if midpoint_map else f"{target_hour:02d}00 local"
            area_points = midpoint_map.points if midpoint_map else []
            missing_maps = sum(not m.points for m in area_maps)
            if missing_maps:
                area_map_note = f"Area wind data unavailable for {missing_maps} of {len(area_maps)} requested maps; the model forecast horizon or missing fields may limit later days."
        except Exception as exc:
            area_map_note = f"Forecast area grid unavailable ({exc})."
    model_summaries = []
    model_runs = [ModelForecastRun(name=resolved_model, hours=[hour for hour in hours if start_hour <= hour.time.hour <= end_hour])]
    if compare_models:
        comparison_models = [
            item
            for item in compare_models
            if item not in {requested_model, resolved_model, AUTO_PRIMARY_MODEL}
        ]
        comparison_runs, unavailable_models = client.fetch_model_runs(
            venue=weather_venue,
            forecast_date=forecast_date,
            models=comparison_models,
            start_hour=start_hour,
            end_hour=end_hour,
            forecast_days=normalized_forecast_days,
        )
        model_runs.extend(comparison_runs)
        model_summaries = summarize_model_runs(comparison_runs, unavailable_models)
    if pressure_level_note:
        model_summaries.append(pressure_level_note)
    if boundary_layer_note:
        model_summaries.append(boundary_layer_note)
    if area_map_note:
        model_summaries.append(area_map_note)
    selected_profile_model = resolve_profile_model(profile_model, resolved_model)
    profiles = []
    profile = None
    target_hour = round((start_hour + end_hour) / 2)
    try:
        profiles = client.fetch_profiles(
            latitude=race_area.latitude if race_area else venue.latitude,
            longitude=race_area.longitude if race_area else venue.longitude,
            timezone=venue.timezone, forecast_date=forecast_date,
            model=selected_profile_model, forecast_days=normalized_forecast_days,
            target_hours=tuple(sorted({9,12,15,17,target_hour})),
        )
        water_by_time = {h.time.strftime("%Y-%m-%d %H:%M local"):h.sea_surface_temperature for h in hours}
        profiles = [replace(p,water_temperature_c=water_by_time.get(p.time_label)) for p in profiles]
        profile = next((p for p in profiles if p.time_label == f"{forecast_date} {target_hour:02d}:00 local"), None)
        if profile is None:
            model_summaries.append(f"{selected_profile_model} midpoint sounding unavailable; UKV has about a two-day range. Available evolution snapshots are retained.")
    except Exception as exc:
        model_summaries.append(f"{selected_profile_model} soundings unavailable ({exc}).")
    geography_profile = build_geography_profile(venue, race_area)
    return analyze_forecast(
        venue=venue,
        event=event or EventMetadata(),
        race_area=race_area,
        forecast_date=forecast_date,
        forecast_hours=hours,
        start_hour=start_hour,
        end_hour=end_hour,
        model_name=resolved_model,
        model_summaries=model_summaries,
        model_runs=model_runs,
        area_points=area_points,
        area_map_time=area_map_time,
        area_maps=area_maps,
        area_map_mode=normalize_area_map_mode(area_map_mode),
        geography_profile=geography_profile,
        profile=profile,
        profiles=profiles,
        forecast_days=normalized_forecast_days,
    )


def normalize_primary_model(model: str | None) -> str:
    if not model:
        return AUTO_PRIMARY_MODEL
    return model


def fetch_primary_forecast(
    client: OpenMeteoClient,
    venue: Venue,
    forecast_date: str,
    requested_model: str,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    race_area: RaceArea | None = None,
) -> tuple[str, list[ForecastHour]]:
    if requested_model != AUTO_PRIMARY_MODEL:
        return requested_model, client.fetch(venue, forecast_date, model=requested_model, forecast_days=forecast_days)

    failures: list[str] = []
    for candidate in HIGHEST_RESOLUTION_MODEL_ORDER:
        try:
            hours = client.fetch(venue, forecast_date, model=candidate, forecast_days=forecast_days)
        except Exception as exc:
            failures.append(f"{candidate}: {exc}")
            continue
        if hours:
            if race_area is not None:
                # Check domain coverage around the point before committing to
                # a regional model. A 3x3 grid covers the boundary and centre.
                try:
                    client.fetch_area_points(race_area, forecast_date, 13, model=candidate, grid_size=3)
                except Exception as exc:
                    if "no data is available for this location" in str(exc).lower():
                        failures.append(f"{candidate}: surrounding area crosses model coverage")
                        continue
                    # Area maps are optional; their error is reported later.
            return candidate, hours
        failures.append(f"{candidate}: no hourly data")
    detail = "; ".join(failures[:4])
    raise RuntimeError(f"No explicit Open-Meteo model was available for this venue/date. {detail}")


def fill_missing_925hpa_winds(
    client: OpenMeteoClient,
    venue: Venue,
    forecast_date: str,
    hours: list[ForecastHour],
    primary_model: str,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
) -> tuple[list[ForecastHour], str | None]:
    missing = [
        hour
        for hour in hours
        if hour.wind_speed_925hpa is None or hour.wind_direction_925hpa is None
    ]
    if not missing or primary_model == PRESSURE_LEVEL_WIND_MODEL:
        return hours, None

    try:
        fallback_hours = client.fetch(venue, forecast_date, model=PRESSURE_LEVEL_WIND_MODEL, forecast_days=forecast_days)
    except Exception as exc:
        return hours, f"925 hPa wind unavailable from {primary_model}; ECMWF fallback failed ({exc})."

    fallback_by_time = {hour.time: hour for hour in fallback_hours}
    filled = 0
    merged: list[ForecastHour] = []
    for hour in hours:
        fallback = fallback_by_time.get(hour.time)
        if (
            fallback is not None
            and (hour.wind_speed_925hpa is None or hour.wind_direction_925hpa is None)
            and fallback.wind_speed_925hpa is not None
            and fallback.wind_direction_925hpa is not None
        ):
            merged.append(
                replace(
                    hour,
                    wind_speed_925hpa=fallback.wind_speed_925hpa,
                    wind_direction_925hpa=fallback.wind_direction_925hpa,
                )
            )
            filled += 1
        else:
            merged.append(hour)

    if filled:
        return merged, f"925 hPa wind filled from {PRESSURE_LEVEL_WIND_MODEL}; primary surface model is {primary_model}."
    return hours, f"925 hPa wind unavailable from {primary_model}; {PRESSURE_LEVEL_WIND_MODEL} returned no matching pressure-level wind."


def fill_missing_boundary_layer(
    client: OpenMeteoClient,
    venue: Venue,
    forecast_date: str,
    hours: list[ForecastHour],
    primary_model: str,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
) -> tuple[list[ForecastHour], str | None]:
    missing = [hour for hour in hours if hour.boundary_layer_height is None]
    if not missing or primary_model == BOUNDARY_LAYER_MODEL:
        return hours, None

    try:
        fallback_hours = client.fetch(venue, forecast_date, model=BOUNDARY_LAYER_MODEL, forecast_days=forecast_days)
    except Exception as exc:
        return hours, f"Boundary layer height unavailable from {primary_model}; GFS fallback failed ({exc})."

    fallback_by_time = {hour.time: hour for hour in fallback_hours}
    filled = 0
    merged: list[ForecastHour] = []
    for hour in hours:
        fallback = fallback_by_time.get(hour.time)
        if (
            fallback is not None
            and hour.boundary_layer_height is None
            and fallback.boundary_layer_height is not None
        ):
            merged.append(replace(hour, boundary_layer_height=fallback.boundary_layer_height))
            filled += 1
        else:
            merged.append(hour)

    if filled:
        return merged, f"Boundary layer height filled from {BOUNDARY_LAYER_MODEL}; primary surface model is {primary_model}."
    return hours, f"Boundary layer height unavailable from {primary_model}; {BOUNDARY_LAYER_MODEL} returned no matching boundary-layer data."


def fetch_profile(
    client: OpenMeteoClient,
    venue: Venue,
    race_area: RaceArea | None,
    forecast_date: str,
    target_hour: int,
    model: str = PROFILE_MODEL,
) -> tuple[ForecastProfile | None, str | None]:
    latitude = race_area.latitude if race_area else venue.latitude
    longitude = race_area.longitude if race_area else venue.longitude
    try:
        profile = client.fetch_profile(
            latitude=latitude,
            longitude=longitude,
            timezone=venue.timezone,
            forecast_date=forecast_date,
            target_hour=target_hour,
            model=model,
        )
    except Exception as exc:
        return None, f"{model} profile unavailable for sounding chart ({exc})."
    if sum(level.temperature_c is not None for level in profile.levels) < 2:
        return None, f"{model} sounding unavailable: fewer than two temperature levels. UKV has about a two-day range; choose UKMO Global or Seamless for longer forecasts."
    return profile, None


def build_geography_profile(venue: Venue, race_area: RaceArea | None) -> VenueGeographyProfile | None:
    profiles = [
        profile
        for profile in (
            build_terrain_profile(venue, race_area),
            build_osm_geography_profile(race_area),
        )
        if profile is not None
    ]
    if not profiles:
        return None
    summary: list[str] = []
    counts: dict[str, int] = {}
    impacts: list[GeographySectorImpact] = []
    for profile in profiles:
        summary.extend(profile.summary)
        counts.update(profile.feature_counts)
        impacts.extend(profile.sector_impacts)
    return VenueGeographyProfile(
        source="; ".join(profile.source for profile in profiles),
        radius_km=max(profile.radius_km for profile in profiles),
        summary=summary,
        feature_counts=counts,
        sector_impacts=impacts,
    )


def custom_venue(
    name: str,
    latitude: float,
    longitude: float,
    race_area_name: str = "Race area",
    race_radius_nm: float = 2.0,
    timezone: str = "auto",
) -> Venue:
    key = slugify(name) or f"custom_{latitude:.4f}_{longitude:.4f}"
    return Venue(
        key=key,
        name=name,
        latitude=latitude,
        longitude=longitude,
        timezone=timezone,
        shoreline_axis_deg=0,
        notes=(),
        race_areas=(
            RaceArea(
                name=race_area_name,
                latitude=latitude,
                longitude=longitude,
                radius_nm=race_radius_nm,
                notes=(),
            ),
        ),
    )


def build_custom_forecast_html(
    name: str,
    latitude: float,
    longitude: float,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    race_area_name: str = "Race area",
    race_radius_nm: float = 2.0,
    event: EventMetadata | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> str:
    venue = custom_venue(
        name=name,
        latitude=latitude,
        longitude=longitude,
        race_area_name=race_area_name,
        race_radius_nm=race_radius_nm,
    )
    forecast = build_forecast_for_venue(
        venue=venue,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )
    return render_forecast_html(forecast)


def build_custom_forecast_result(
    name: str,
    latitude: float,
    longitude: float,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    race_area_name: str = "Race area",
    race_radius_nm: float = 2.0,
    event: EventMetadata | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
    course_latitude: float | None = None,
    course_longitude: float | None = None,
) -> dict[str, object]:
    venue = custom_venue(
        name=name,
        latitude=latitude,
        longitude=longitude,
        race_area_name=race_area_name,
        race_radius_nm=race_radius_nm,
    )
    if course_latitude is not None or course_longitude is not None:
        if course_latitude is None or course_longitude is None or not (-85 <= course_latitude <= 85 and -180 <= course_longitude <= 180):
            raise ValueError("Enter valid paired course coordinates.")
        venue = replace(venue, race_areas=tuple(replace(area, latitude=course_latitude, longitude=course_longitude) for area in venue.race_areas))
    forecast = build_forecast_for_venue(
        venue=venue,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )
    return {
        "html": render_forecast_html(forecast),
        "reasoning_context": reasoning_context(forecast),
        "wind_maps": wind_maps_payload(forecast.area_maps),
        "area_map_mode": forecast.area_map_mode,
        "area_grid_size": normalize_area_grid_size(area_grid_size, forecast.race_area.radius_nm if forecast.race_area else None),
        "forecast_days": normalize_forecast_days(forecast_days),
    }


def reasoning_context(forecast: SailingForecast) -> dict:
    """Inputs for the same browser reasoning engine used on GitHub Pages."""
    def hour_data(hour):
        return dict(asdict(hour), time=hour.time.isoformat(timespec="minutes"), time_text=hour.time.isoformat(timespec="minutes"))
    return {
        "model": forecast.model_name,
        "hours": [hour_data(h) for h in forecast.source_hours],
        "profiles": [dict(asdict(p), key=p.time_label.replace(" ", "T", 1)[:16]) for p in forecast.profiles],
        "model_runs": [{"name": run.name, "hours": [hour_data(h) for h in run.hours]} for run in forecast.model_runs],
    }


def wind_maps_payload(area_maps: list[AreaForecastMap]) -> list[dict[str, object]]:
    return [
        {
            "key": area_map.key,
            "date": area_map.date,
            "hour": area_map.hour,
            "time_label": area_map.time_label,
            "points": [area_point_payload(point) for point in area_map.points],
        }
        for area_map in area_maps
    ]


def area_point_payload(point: AreaForecastPoint) -> dict[str, float | None]:
    return {
        "latitude": point.latitude,
        "longitude": point.longitude,
        "wind_direction_10m": point.wind_direction_10m,
        "wind_speed_10m": point.wind_speed_10m,
        "wind_gust_10m": point.wind_gust_10m,
        "cloud_cover": point.cloud_cover,
        "sea_level_pressure": point.sea_level_pressure,
    }


def build_custom_forecast_text(
    name: str,
    latitude: float,
    longitude: float,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    race_area_name: str = "Race area",
    race_radius_nm: float = 2.0,
    event: EventMetadata | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> str:
    venue = custom_venue(
        name=name,
        latitude=latitude,
        longitude=longitude,
        race_area_name=race_area_name,
        race_radius_nm=race_radius_nm,
    )
    forecast = build_forecast_for_venue(
        venue=venue,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )
    return render_forecast_text(forecast)


def build_forecast_text(
    venue_key: str,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    event: EventMetadata | None = None,
    race_area_name: str | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> str:
    forecast = build_forecast(
        venue_key=venue_key,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )
    return render_forecast_text(forecast)


def build_forecast_html(
    venue_key: str,
    forecast_date: str,
    start_hour: int,
    end_hour: int,
    event: EventMetadata | None = None,
    race_area_name: str | None = None,
    model: str = AUTO_PRIMARY_MODEL,
    compare_models: list[str] | None = None,
    area_map_mode: str = "barbs",
    area_grid_size: int | str = AUTO_AREA_GRID_SIZE,
    forecast_days: int = DEFAULT_FORECAST_DAYS,
    profile_model: str = "auto",
) -> str:
    forecast = build_forecast(
        venue_key=venue_key,
        forecast_date=forecast_date,
        start_hour=start_hour,
        end_hour=end_hour,
        event=event,
        race_area_name=race_area_name,
        model=model,
        compare_models=compare_models,
        area_map_mode=area_map_mode,
        area_grid_size=area_grid_size,
        forecast_days=forecast_days,
        profile_model=profile_model,
    )
    return render_forecast_html(forecast)


def normalize_area_map_mode(value: str | None) -> str:
    if value == "streamlines":
        return "streamlines"
    return "barbs"


def normalize_area_grid_size(value: int | str | None, radius_nm: float | None = None) -> int:
    if value in {None, "", AUTO_AREA_GRID_SIZE}:
        return proportional_area_grid_size(radius_nm)
    try:
        grid_size = int(value)
    except (TypeError, ValueError):
        return proportional_area_grid_size(radius_nm)
    if 3 <= grid_size <= MAX_AREA_GRID_SIZE and grid_size % 2 == 1:
        return grid_size
    return proportional_area_grid_size(radius_nm)


def proportional_area_grid_size(radius_nm: float | None) -> int:
    if radius_nm is None or radius_nm <= 0:
        return DEFAULT_AREA_GRID_SIZE
    scaled = round(DEFAULT_AREA_GRID_SIZE * (radius_nm / BASE_AREA_GRID_RADIUS_NM))
    odd_size = scaled if scaled % 2 == 1 else scaled + 1
    return max(3, min(MAX_AREA_GRID_SIZE, odd_size))


def normalize_forecast_days(value: int | str | None) -> int:
    try:
        days = int(value or DEFAULT_FORECAST_DAYS)
    except (TypeError, ValueError):
        return DEFAULT_FORECAST_DAYS
    if days in {1, 2, 3, 4, 5}:
        return days
    return DEFAULT_FORECAST_DAYS


def find_race_area(race_areas: tuple[RaceArea, ...], name: str | None) -> RaceArea | None:
    if not race_areas:
        return None
    if not name:
        return race_areas[0]
    normalized = name.casefold()
    for race_area in race_areas:
        if race_area.name.casefold() == normalized:
            return race_area
    available = ", ".join(area.name for area in race_areas)
    raise ValueError(f"Unknown race area '{name}'. Available race areas: {available}")


def venue_payload() -> list[dict[str, object]]:
    return [
        {
            "key": venue.key,
            "name": venue.name,
            "latitude": venue.latitude,
            "longitude": venue.longitude,
            "timezone": venue.timezone,
            "default_models": list(venue.default_models),
            "race_areas": [
                {
                    "name": area.name,
                    "latitude": area.latitude,
                    "longitude": area.longitude,
                    "radius_nm": area.radius_nm,
                    "notes": list(area.notes),
                }
                for area in venue.race_areas
            ],
        }
        for venue in VENUES.values()
    ]


def slugify(value: str) -> str:
    chars = []
    for char in value.lower():
        if char.isalnum():
            chars.append(char)
        elif chars and chars[-1] != "_":
            chars.append("_")
    return "".join(chars).strip("_")
