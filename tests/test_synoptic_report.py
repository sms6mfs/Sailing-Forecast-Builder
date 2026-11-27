from types import SimpleNamespace
from pathlib import Path
import re
import subprocess
import unittest

from sailing_forecast.models import EventMetadata
from sailing_forecast.render_html import render_synoptic_chart_section


class SynopticReportTests(unittest.TestCase):
    def forecast(self, url='auto'):
        return SimpleNamespace(event=EventMetadata(synoptic_chart_url=url), forecast_date='2026-11-27', forecast_days=3,
                               race_window='0900-1800 local', source_hours=[SimpleNamespace(grid_timezone='Europe/London')],
                               venue=SimpleNamespace(timezone='auto'))

    def test_python_report_embeds_date_range_start_hour_and_timezone(self):
        html = render_synoptic_chart_section(self.forecast())
        self.assertIn('"date": "2026-11-27"', html)
        self.assertIn('"days": 3', html)
        self.assertIn('"hour": 9', html)
        self.assertIn('"timezone": "Europe/London"', html)
        self.assertIn('generated_at_epoch', html)
        self.assertIn('createSynopticEngine', html)
        self.assertEqual(html.count('</script>'), 1)
        script = re.search(r'<script>(.*?)</script>', html, re.S).group(1)
        subprocess.run(['node', '--check'], input=script, text=True, check=True, capture_output=True)

    def test_custom_chart_and_omission_still_work(self):
        self.assertEqual(render_synoptic_chart_section(self.forecast('')), '')
        html = render_synoptic_chart_section(self.forecast('https://example.com/chart.gif'))
        self.assertIn('src="https://example.com/chart.gif"', html)
        self.assertNotIn('createSynopticEngine', html)

    def test_default_is_automatic(self):
        self.assertEqual(EventMetadata().synoptic_chart_url, 'auto')
