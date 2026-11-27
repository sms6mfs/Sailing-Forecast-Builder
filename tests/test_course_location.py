from unittest import TestCase
from unittest.mock import patch
from sailing_forecast.app import build_custom_forecast_result, build_forecast_for_venue, custom_venue
from dataclasses import replace


class CourseLocationTests(TestCase):
    def test_custom_request_keeps_venue_and_course_separate(self):
        with patch('sailing_forecast.app.build_forecast_for_venue', side_effect=RuntimeError('captured')) as build:
            with self.assertRaisesRegex(RuntimeError, 'captured'):
                build_custom_forecast_result('Test club', 50.72, -1.99, '2026-11-27', 10, 15, course_latitude=50.703, course_longitude=-1.9765)
        venue = build.call_args.kwargs['venue']
        self.assertEqual(venue.latitude, 50.72)
        self.assertEqual(venue.race_areas[0].latitude, 50.703)
        self.assertEqual(venue.race_areas[0].longitude, -1.9765)

    def test_surface_weather_uses_course_not_club(self):
        venue = custom_venue('Test club', 50.72, -1.99)
        venue = replace(venue, race_areas=tuple(replace(a, latitude=50.703, longitude=-1.9765) for a in venue.race_areas))
        with patch('sailing_forecast.app.fetch_primary_forecast', side_effect=RuntimeError('captured')) as fetch:
            with self.assertRaisesRegex(RuntimeError, 'captured'):
                build_forecast_for_venue(venue, '2026-11-27', 10, 15)
        requested = fetch.call_args.args[1]
        self.assertEqual((requested.latitude, requested.longitude), (50.703, -1.9765))

    def test_incomplete_course_coordinates_rejected(self):
        with self.assertRaisesRegex(ValueError, 'paired course'):
            build_custom_forecast_result('Test club', 50.72, -1.99, '2026-11-27', 10, 15, course_latitude=50.703)
