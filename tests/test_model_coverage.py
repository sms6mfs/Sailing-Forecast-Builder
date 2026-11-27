"""Regional model edge regression: point valid, surrounding map invalid."""
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

from sailing_forecast.app import fetch_primary_forecast
from sailing_forecast.models import RaceArea, Venue


class ModelCoverageTests(unittest.TestCase):
    def test_python_auto_checks_surrounding_domain(self):
        class Client:
            def fetch(self,*args,model=None,**kwargs): return [model]
            def fetch_area_points(self,*args,model=None,**kwargs):
                if model=='icon_d2':
                    raise RuntimeError('No data is available for this location')
                return [model]
        venue=Venue('poole','Poole',50.703,-1.9765,'Europe/London',0,())
        area=RaceArea('Race area',50.703,-1.9765,2)
        with patch('sailing_forecast.app.HIGHEST_RESOLUTION_MODEL_ORDER',('icon_d2','ukmo_uk_deterministic_2km')):
            model,hours=fetch_primary_forecast(Client(),venue,'2026-11-27','auto_highest_resolution',1,area)
        self.assertEqual(model,'ukmo_uk_deterministic_2km')

    def test_browser_auto_rejects_domain_edge_and_reuses_maps(self):
        script="""const vm=require('vm'),fs=require('fs');
        const source=fs.readFileSync('web/app.js','utf8');
        const maps=[{key:'13',points:[{latitude:50.703,longitude:-1.9765}]}];const calls=[];
        const ctx={AUTO_PRIMARY_MODEL:'auto',DEFAULT_AREA_GRID_SIZE:15,AREA_MAP_HOURS:[13],
          HIGHEST_RESOLUTION_MODEL_ORDER:['icon_d2','ukmo_uk_deterministic_2km'],
          fetchForecast:async()=>[{wind_speed_10m:18}],
          fetchAreaMaps:async(a,d,n,h,m)=>{calls.push(m);if(m==='icon_d2')throw Error('No data is available for this location');return maps;}};
        vm.createContext(ctx);
        vm.runInContext(source.slice(source.indexOf('async function fetchPrimaryForecast('),source.indexOf('async function fetchForecast(')),ctx);
        ctx.fetchPrimaryForecast({},'2026-11-27','auto',1,{latitude:50.703,longitude:-1.9765},15)
        .then(result=>console.log(JSON.stringify({model:result[0],maps:result[2],calls})));"""
        result=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        self.assertEqual(result['model'],'ukmo_uk_deterministic_2km')
        self.assertEqual(result['calls'],['icon_d2','ukmo_uk_deterministic_2km'])
        self.assertTrue(result['maps'][0]['points'])

    def test_browser_does_not_change_explicit_model(self):
        script="""const vm=require('vm'),fs=require('fs');const source=fs.readFileSync('web/app.js','utf8');
        const ctx={AUTO_PRIMARY_MODEL:'auto',DEFAULT_AREA_GRID_SIZE:15,fetchForecast:async()=>[{}]};vm.createContext(ctx);
        vm.runInContext(source.slice(source.indexOf('async function fetchPrimaryForecast('),source.indexOf('async function fetchForecast(')),ctx);
        ctx.fetchPrimaryForecast({},'2026-11-27','icon_d2',1,{}).then(r=>console.log(JSON.stringify(r[0])));"""
        result=json.loads(subprocess.check_output(['node','-e',script],cwd=Path(__file__).resolve().parents[1]))
        self.assertEqual(result,'icon_d2')


if __name__=='__main__': unittest.main()
