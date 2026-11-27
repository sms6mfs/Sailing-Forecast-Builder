from datetime import datetime, timedelta
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from sailing_forecast.app import build_forecast_for_venue, wind_maps_payload
from sailing_forecast.models import RaceArea, Venue
from sailing_forecast.open_meteo import OpenMeteoClient
from sailing_forecast.render_html import render_forecast_area_maps


class MultiDayAreaMapTests(unittest.TestCase):
    area = RaceArea('Test course', 50.7, -1.98, 2)
    venue = Venue('test', 'Test venue', 50.7, -1.98, 'Europe/London', 0, (), (area,))

    def weather(self, days=3):
        times = [(datetime(2026, 11, 30) + timedelta(days=d)).strftime('%Y-%m-%d') + f'T{hour:02}:00' for d in range(days) for hour in (11, 13)]
        return {'hourly': {'time': times, 'wind_speed_10m': [10 + i * 5 for i in range(len(times))],
                           'wind_direction_10m': [170] * len(times), 'wind_gusts_10m': [None] * len(times)}}

    def fetch_maps(self, weather=None, days=3):
        client = OpenMeteoClient()
        with patch.object(client, '_get_json', return_value=weather or self.weather()) as request:
            maps = client.fetch_area_maps(self.area, '2026-11-30', [11, 13], model='ukmo_seamless', grid_size=3, forecast_days=days)
        return maps, request

    def test_each_day_uses_its_own_timestamp_and_api_range(self):
        maps, request = self.fetch_maps()
        self.assertEqual(len(maps), 6)
        self.assertEqual([m.points[0].wind_speed_10m for m in maps], [10, 15, 20, 25, 30, 35])
        self.assertEqual([m.date for m in maps], ['2026-11-30'] * 2 + ['2026-12-01'] * 2 + ['2026-12-02'] * 2)
        self.assertEqual(request.call_count, 1)  # One spatial batch, not one request per day/time.
        self.assertEqual(request.call_args.args[1]['end_date'], '2026-12-02')
        self.assertEqual(request.call_args.args[1]['models'], 'ukmo_seamless')

    def test_spatial_batches_merge_by_date_and_hour(self):
        client = OpenMeteoClient()
        with patch('sailing_forecast.open_meteo.AREA_POINT_BATCH_SIZE', 2), patch.object(client, '_get_json', side_effect=lambda url, params: [self.weather() for _ in params['latitude'].split(',')]):
            maps = client.fetch_area_maps(self.area, '2026-11-30', [11, 13], grid_size=3, forecast_days=3)
        self.assertEqual(len(maps), 6)
        self.assertEqual([len(m.points) for m in maps], [9] * 6)
        self.assertEqual({p.wind_speed_10m for p in maps[4].points}, {30})

    def test_missing_later_day_does_not_repeat_first_day(self):
        maps, _ = self.fetch_maps(self.weather(days=1))
        self.assertEqual([len(m.points) for m in maps], [1, 1, 0, 0, 0, 0])
        self.assertEqual(maps[-1].time_label, '2026-12-02 13:00 local')

    def test_missing_wind_is_not_calm_but_real_zero_is_retained(self):
        data = self.weather()
        data['hourly']['wind_speed_10m'][:2] = [None, 0]
        data['hourly']['wind_direction_10m'][1] = 0
        data['hourly']['cloud_cover'] = [20]  # Partial optional array must not abort later maps.
        maps, _ = self.fetch_maps(data)
        self.assertEqual(maps[0].points, [])
        self.assertEqual(maps[1].points[0].wind_speed_10m, 0)
        self.assertEqual(maps[1].points[0].wind_direction_10m, 0)
        self.assertIsNone(maps[1].points[0].wind_gust_10m)
        self.assertIsNone(maps[-1].points[0].cloud_cover)

    def test_single_day_labels_stay_compact(self):
        maps, request = self.fetch_maps(days=1)
        self.assertEqual([m.time_label for m in maps], ['11:00 local', '13:00 local'])
        self.assertEqual(request.call_args.args[1]['end_date'], '2026-11-30')

    def test_html_and_api_include_all_dated_maps(self):
        maps, _ = self.fetch_maps()
        forecast = SimpleNamespace(area_maps=maps, area_points=[], race_area=self.area, venue=self.venue, area_map_mode='barbs')
        html = render_forecast_area_maps(forecast)
        self.assertEqual(html.count('<svg'), 6)
        for m in maps:
            self.assertIn(f'<h3>{m.time_label} Wind Map</h3>', html)
        payload = wind_maps_payload(maps)
        self.assertEqual(len({m['key'] for m in payload}), 6)
        self.assertEqual(payload[2]['key'], '2026-12-01T11:00')
        self.assertEqual(payload[2]['date'], '2026-12-01')

    def test_full_python_builder_passes_forecast_duration_to_maps(self):
        maps, _ = self.fetch_maps()
        with patch('sailing_forecast.app.OpenMeteoClient') as client_class, \
             patch('sailing_forecast.app.fetch_primary_forecast', return_value=('ukmo_seamless', [])), \
             patch('sailing_forecast.app.fill_missing_925hpa_winds', return_value=([], None)), \
             patch('sailing_forecast.app.fill_missing_boundary_layer', return_value=([], None)), \
             patch('sailing_forecast.app.build_geography_profile', return_value=None), \
             patch('sailing_forecast.app.analyze_forecast') as analyze:
            client = client_class.return_value
            client.fetch_area_maps.return_value = maps
            client.fetch_profiles.return_value = []
            build_forecast_for_venue(self.venue, '2026-11-30', 10, 18, forecast_days=3)
            self.assertEqual(client.fetch_area_maps.call_args.kwargs['forecast_days'], 3)
            self.assertEqual(analyze.call_args.kwargs['area_maps'], maps)
            self.assertEqual(analyze.call_args.kwargs['area_points'], maps[1].points)


if __name__ == '__main__':
    unittest.main()
