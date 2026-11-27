import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]


class WebBundleTests(unittest.TestCase):
    def test_embedded_engine_is_current(self):
        subprocess.check_call([sys.executable,'tools/build_web.py','--check'],cwd=ROOT)

    def test_report_works_without_standalone_script_and_with_cached_old_script(self):
        script="""const fs=require('fs'),vm=require('vm');const source=fs.readFileSync('web/app.js','utf8');
        const engine=source.slice(0,source.indexOf('// END GENERATED SOUNDING ENGINE'));
        const functions=source.slice(source.indexOf('function renderProfileSection('),source.indexOf('function renderWeatherAreaMap('));
        const results=[];
        for(const cached of [false,true]) {
          const ctx={escapeHtml:s=>String(s),renderList:notes=>notes.join(' '),renderWindBarbSvgPath:()=>''};
          vm.createContext(ctx);
          if(cached)vm.runInContext('const Sounding = {old:true};',ctx);
          vm.runInContext(engine,ctx);vm.runInContext(functions,ctx);
          const profile={key:'2026-11-27T12:00',time_label:'12:00 local',model_name:'ukmo_uk_deterministic_2km',levels:[
            {pressure_hpa:1000,temperature_c:18,relative_humidity_pct:60},
            {pressure_hpa:925,temperature_c:12,relative_humidity_pct:70}]};
          const html=ctx.renderProfileSection({profiles:[profile],profile_model:profile.model_name,venue:{latitude:50,longitude:-2}});
          results.push(html.includes('<svg') && html.includes('Sounding evolution'));
        }
        console.log(JSON.stringify(results));"""
        result=json.loads(subprocess.check_output(['node','-e',script],cwd=ROOT))
        self.assertEqual(result,[True,True])

    def test_index_loads_self_contained_app(self):
        html=(ROOT/'web/index.html').read_text()
        self.assertNotIn('src="./sounding.js',html)
        self.assertIn('src="./app.js?',html)


if __name__=='__main__': unittest.main()
