import json
import math
from pathlib import Path
import subprocess
import unittest
from xml.etree import ElementTree

from sailing_forecast.models import ForecastProfile, ForecastProfileLevel
from sailing_forecast.sounding import dewpoint, moist_temperature, parcel, skewt_svg, sounding_notes, diagnostics, KAPPA
from sailing_forecast.open_meteo import OpenMeteoClient


def level(p, t, rh=70, wind=10, direction=240):
    return ForecastProfileLevel(p,t,rh,wind,direction,None)


class SoundingTests(unittest.TestCase):
    def test_sounding_model_selection(self):
        from sailing_forecast.app import resolve_profile_model
        for model in ('ukmo_uk_deterministic_2km','ukmo_global_deterministic_10km','ukmo_seamless'):
            self.assertEqual(resolve_profile_model('auto',model),model)
            self.assertEqual(resolve_profile_model(model,'gfs_seamless'),model)
        self.assertEqual(resolve_profile_model('auto','icon_d2'),'ecmwf_ifs025')
        with self.assertRaises(ValueError): resolve_profile_model('unknown','gfs_seamless')

    def test_python_build_forwards_selected_model_and_water_temperature(self):
        from datetime import datetime
        from types import SimpleNamespace
        from unittest.mock import patch
        from sailing_forecast.app import build_forecast_for_venue
        from sailing_forecast.models import Venue
        venue=Venue('test','Test',50,-2,'Europe/London',0,())
        hour=SimpleNamespace(time=datetime(2026,11,27,13),sea_surface_temperature=11.5,
                             wind_speed_925hpa=20,wind_direction_925hpa=220,boundary_layer_height=800)
        profile=ForecastProfile('ukmo_global_deterministic_10km','2026-11-27 13:00 local',50,-2,[level(1000,18),level(925,12)])
        with patch('sailing_forecast.app.OpenMeteoClient') as factory, patch('sailing_forecast.app.build_geography_profile',return_value=None), patch('sailing_forecast.app.analyze_forecast') as analyze:
            factory.return_value.fetch.return_value=[hour]
            factory.return_value.fetch_profiles.return_value=[profile]
            build_forecast_for_venue(venue,'2026-11-27',11,15,model='gfs_seamless',profile_model='ukmo_global_deterministic_10km')
            self.assertEqual(factory.return_value.fetch_profiles.call_args.kwargs['model'],'ukmo_global_deterministic_10km')
            self.assertEqual(analyze.call_args.kwargs['profile'].water_temperature_c,11.5)
            self.assertEqual(len(analyze.call_args.kwargs['profiles']),1)

    def test_evolution_profiles_use_one_http_request(self):
        class Client(OpenMeteoClient):
            calls=0
            def _get_json(self,url,params):
                self.calls+=1
                return {'elevation':0,'hourly':{'time':['2026-11-27T09:00','2026-11-27T12:00','2026-11-27T15:00'],
                    'temperature_1000hPa':[15,16,17],'relative_humidity_1000hPa':[70,70,70],
                    'temperature_925hPa':[10,11,12]}}
        client=Client()
        profiles=client.fetch_profiles(50,-2,'Europe/London','2026-11-27','ukmo_uk_deterministic_2km')
        self.assertEqual(client.calls,1)
        self.assertEqual(len(profiles),3)
        self.assertIn('2026-11-27 12:00',profiles[1].time_label)

    def test_browser_fetch_forwards_ukmo_and_surface_metadata(self):
        script="""const fs=require('fs'),vm=require('vm');const source=fs.readFileSync('web/app.js','utf8');
        let requested;const ctx={PROFILE_MODEL:'ecmwf_ifs025',PROFILE_PRESSURE_LEVELS:[1000,925],
        forecastEndDate:d=>d,profileTimeLabel:t=>t,valueAt:(h,k,i)=>h[k]?.[i]??null,
        openMeteoJson:async(url,p)=>{requested=p.models;return {elevation:0,hourly:{time:['2026-11-27T12:00'],surface_pressure:[1010],temperature_2m:[18],relative_humidity_2m:[60],temperature_1000hPa:[17],temperature_925hPa:[12]}};}};
        vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('async function fetchProfiles('),source.indexOf('function analyzeForecast(')),ctx);
        ctx.fetchProfiles({latitude:50,longitude:-2},'2026-11-27',1,'ukmo_uk_deterministic_2km').then(p=>console.log(JSON.stringify([requested,p[0].model_name,p[0].levels[0].is_surface])));"""
        result=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        self.assertEqual(result,['ukmo_uk_deterministic_2km','ukmo_uk_deterministic_2km',True])

    def test_richardson_uses_vector_shear_and_excludes_surface(self):
        a=ForecastProfileLevel(1000,20,50,15,180,100)
        b=ForecastProfileLevel(900,5,50,15,210,1000)
        surface=ForecastProfileLevel(1010,20,60,8,180,0,True)
        profile=ForecastProfile('ukmo_uk_deterministic_2km','12:00',50,-2,[surface,a,b],11.5)
        result=diagnostics(profile)
        self.assertEqual(len(result['ri_layers']),1)
        self.assertLess(result['ri_layers'][0]['ri'],0)
        self.assertEqual(result['marine_delta'],8.5)
        # Same speed and direction means zero resolved vector shear, not Ri=0.
        b=ForecastProfileLevel(900,5,50,15,180,1000)
        profile=ForecastProfile('test','12:00',50,-2,[surface,a,b])
        self.assertEqual(diagnostics(profile)['ri_layers'],[])

    def test_diagnostics_python_browser_parity(self):
        from dataclasses import asdict
        levels=[ForecastProfileLevel(1010,20,65,10,170,0,True),
                ForecastProfileLevel(1000,19,70,15,180,100),
                ForecastProfileLevel(925,12,75,20,200,700),
                ForecastProfileLevel(850,5,75,25,220,1500),
                ForecastProfileLevel(700,-10,50,30,240,3000),
                ForecastProfileLevel(500,-30,20,35,250,5500),
                ForecastProfileLevel(300,-50,10,40,260,9000)]
        profile=ForecastProfile('ukmo_uk_deterministic_2km','12:00',50,-2,levels,11.5)
        script="const s=require('./web/sounding.js');const p="+json.dumps(asdict(profile))+";console.log(JSON.stringify(s.diagnostics(p)));"
        actual=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        expected=diagnostics(profile)
        self.assertIsNotNone(expected['tcon_c'])
        for key in ('tcon_c','ccl_pressure','ccl_agl','upper_rh','marine_delta'):
            self.assertAlmostEqual(actual[key],expected[key],places=7)
        self.assertEqual(len(actual['ri_layers']),len(expected['ri_layers']))
        for a,b in zip(actual['ri_layers'],expected['ri_layers']): self.assertAlmostEqual(a['ri'],b['ri'],places=7)

    def test_missing_ukmo_profile_not_mislabelled_as_valid(self):
        from sailing_forecast.app import fetch_profile
        from sailing_forecast.models import Venue
        class Client:
            def fetch_profile(self,**kwargs):
                self.model=kwargs['model']
                return ForecastProfile(self.model,'13:00',50,-2,[level(1010,18)])
        client=Client()
        venue=Venue('test','Test',50,-2,'Europe/London',0,())
        profile,note=fetch_profile(client,venue,None,'2026-11-27',13,model='ukmo_uk_deterministic_2km')
        self.assertIsNone(profile)
        self.assertIn('ukmo_uk_deterministic_2km',note)
        self.assertIn('two-day',note)

    def test_moist_lapse_published_metpy_example(self):
        # https://unidata.github.io/MetPy/latest/api/generated/metpy.calc.moist_lapse.html
        # Constants here are fixed, so allow 0.15 C against MetPy's reference.
        for p, expected in [(850,0.99635104),(700,-8.88958079),(500,-28.38862857),(300,-60.12003999)]:
            self.assertAlmostEqual(moist_temperature(5,925,p),expected,delta=0.15)

    def test_saturated_parcel_lcl_is_origin(self):
        result=parcel([level(1000,20,100)])
        self.assertAlmostEqual(result['lcl_pressure'],1000)
        self.assertAlmostEqual(result['lcl_temperature'],20)
        self.assertEqual(result['lcl_agl'],0)
        self.assertAlmostEqual(result['points'][0][0],20)

    def test_dry_parcel_and_invalid_humidity(self):
        self.assertIsNone(dewpoint(20,0))
        self.assertIsNone(dewpoint(None,70))
        self.assertIsNone(parcel([level(1000,20,0)]))
        result=parcel([level(1000,20,50)])
        self.assertTrue(830 < result['lcl_pressure'] < 880)
        self.assertTrue(all(math.isfinite(t) for t,p in result['points']))

    def test_inversion_and_svg_are_valid(self):
        profile=ForecastProfile('test','13:00 <local>',50,-2,[level(1000,15),level(925,17),level(850,8)])
        self.assertTrue(any('inversion: temperature rises 2.0' in n for n in sounding_notes(profile)))
        svg=skewt_svg(profile,lambda *args:'')
        root=ElementTree.fromstring(svg)
        labels={n.text:float(n.attrib['y']) for n in root.iter('{http://www.w3.org/2000/svg}text') if n.text in ('1000','100')}
        self.assertGreater(labels['1000'],labels['100'])
        self.assertNotIn('nan',svg.lower())
        self.assertIn('&lt;local&gt;',svg)

    def test_surface_anchor_removes_underground_levels(self):
        class Client(OpenMeteoClient):
            def _get_json(self,url,params):
                assert 'surface_pressure' in params['hourly']
                return {'elevation':900,'hourly':{'time':['2026-11-27T13:00'],
                    'surface_pressure':[905.5], 'temperature_2m':[14], 'relative_humidity_2m':[60],
                    'temperature_1000hPa':[20], 'temperature_925hPa':[16], 'temperature_900hPa':[13]}}
        profile=Client().fetch_profile(50,-2,'Europe/London','2026-11-27',13,'ecmwf_ifs025')
        self.assertEqual([l.pressure_hpa for l in profile.levels],[905.5,900])
        self.assertEqual(profile.levels[0].geopotential_height_m,900)

    def test_browser_python_numerical_parity(self):
        script="""const s=require('./web/sounding.js');
        console.log(JSON.stringify([s.dewpoint(20,50),s.moistTemperature(5,925,300),
        s.parcel([{pressure_hpa:1000,temperature_c:20,relative_humidity_pct:50}]).lcl_pressure]));"""
        values=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        expected=[dewpoint(20,50),moist_temperature(5,925,300),parcel([level(1000,20,50)])['lcl_pressure']]
        for a,b in zip(values,expected): self.assertAlmostEqual(a,b,places=8)

    def test_browser_chart_geometry_and_missing_data(self):
        script="""const s=require('./web/sounding.js');
        const profile={key:'test',time_label:'13:00',model_name:'ECMWF',levels:[
          {pressure_hpa:1000,temperature_c:20,relative_humidity_pct:50},
          {pressure_hpa:100,temperature_c:-60,relative_humidity_pct:10}]};
        console.log(JSON.stringify({svg:s.chart(profile,()=>'',x=>x),notes:s.notes({levels:[]})}));"""
        data=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        root=ElementTree.fromstring(data['svg'])
        labels={n.text:float(n.attrib['y']) for n in root.iter('{http://www.w3.org/2000/svg}text') if n.text in ('1000','100')}
        self.assertGreater(labels['1000'],labels['100'])
        self.assertTrue(any('Insufficient' in note for note in data['notes']))
        self.assertNotIn('NaN',data['svg'])


if __name__=='__main__': unittest.main()
