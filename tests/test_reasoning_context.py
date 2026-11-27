import json
from datetime import datetime
from types import SimpleNamespace
import unittest

from sailing_forecast.app import reasoning_context
from sailing_forecast.models import ForecastHour, ForecastProfile, ForecastProfileLevel, ModelForecastRun


class ReasoningContextTests(unittest.TestCase):
    def test_local_web_inputs_are_json_serializable_and_match_browser_schema(self):
        hour=ForecastHour(time=datetime(2026,11,27,12),wind_direction_10m=170,
            wind_speed_10m=18,wind_gust_10m=25,wind_direction_925hpa=210,wind_speed_925hpa=40,
            sea_level_pressure=1005,cloud_cover=80,cloud_cover_low=70,boundary_layer_height=800,
            cape=50,shortwave_radiation=100,temperature_2m=12,precipitation=0.5,
            grid_latitude=50.7,grid_longitude=-1.98,grid_timezone='Europe/London')
        profile=ForecastProfile('ukmo_uk_deterministic_2km','2026-11-27 12:00 local',50.703,-1.9765,
            [ForecastProfileLevel(1010,12,85,18,170,0,True)])
        forecast=SimpleNamespace(model_name=profile.model_name,source_hours=[hour],profiles=[profile],
                                 model_runs=[ModelForecastRun(profile.model_name,[hour])])
        data=json.loads(json.dumps(reasoning_context(forecast)))
        self.assertEqual(data['hours'][0]['time_text'],'2026-11-27T12:00')
        self.assertEqual(data['hours'][0]['precipitation'],0.5)
        self.assertEqual(data['profiles'][0]['key'],'2026-11-27T12:00')
        self.assertEqual(data['model_runs'][0]['hours'][0]['grid_timezone'],'Europe/London')


if __name__=='__main__': unittest.main()
