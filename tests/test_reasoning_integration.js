const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const BrowserGeography=require('../web/geography.js');
const Sounding=require('../web/sounding.js'),ForecastStory=require('../web/forecast_story.js'),ForecastReasoning=require('../web/reasoning.js');
const source=fs.readFileSync('web/app.js','utf8');
const helpers=source.slice(source.indexOf('async function reasoningJson('),source.indexOf('async function buildForecastResult('));
const base={time_text:'2026-11-27T12:00',wind_speed_10m:18,wind_direction_10m:170,wind_gust_10m:25,grid_latitude:50.70,grid_longitude:-1.98,grid_timezone:'Europe/London'};
const profile={key:'2026-11-27T12:00',model_name:'ukmo_uk_deterministic_2km',water_temperature_c:5,levels:[
  {pressure_hpa:1010,temperature_c:12,relative_humidity_pct:85,wind_speed_kt:18,wind_direction_deg:170,geopotential_height_m:0,is_surface:true},
  {pressure_hpa:1000,temperature_c:11.7,relative_humidity_pct:85,wind_speed_kt:25,wind_direction_deg:175,geopotential_height_m:100},
  {pressure_hpa:975,temperature_c:10,relative_humidity_pct:85,wind_speed_kt:35,wind_direction_deg:195,geopotential_height_m:300},
  {pressure_hpa:950,temperature_c:8,relative_humidity_pct:80,wind_speed_kt:40,wind_direction_deg:210,geopotential_height_m:500},
]};
const payload={start_hour:11,end_hour:13,venue:{latitude:50.703,longitude:-1.9765,timezone:'auto'},date:'2026-11-27',forecast_days:1,water_temperature_c:11.5,reference:{latitude:50.6,longitude:-1.98,confirmed_exposed:true}};
function result(){return {html:'<!doctype html><html><head></head><body><header>Baseline</header><p>Model 18 kt</p><div class="panel"><h2>Venue Effects</h2><ul><li>Original venue note</li></ul></div><section class="panel profile-section"><svg>chart-marker</svg><details><summary>Cloud-base calculations</summary>calculated values</details></section><footer>Sources</footer></body></html>',reasoning_context:{model:'ukmo_uk_deterministic_2km',hours:[{...base}],profiles:[structuredClone(profile)],model_runs:[]}};}
async function run(failServices=false,localPack=null) {
  const urls=[];
  const ctx={activeGeographyPack:localPack,BrowserGeography,Sounding,ForecastStory,ForecastReasoning,AbortController,URLSearchParams,setTimeout,clearTimeout,Number,
    statusEl:{},escapeHtml:s=>String(s).replaceAll('<','&lt;'),forecastEndDate:d=>d,valueAt:(h,k,i)=>h[k]?.[i]??null,
    fetch:async(url,options)=>{
      urls.push(url);
      if(failServices)throw new Error('Service offline');
      let body;
      if(url.includes('/elevation?'))body={elevation:Array(81).fill(0)};
      else if(url.includes('overpass'))body={elements:[]};
      else {assert.ok(url.includes('models=ukmo_uk_deterministic_2km'));assert.ok(url.includes('timezone=Europe%2FLondon'));
        body={latitude:50.60,longitude:-1.98,timezone:'Europe/London',hourly:{time:['2026-11-27T12:00'],wind_speed_10m:[27],wind_direction_10m:[175],wind_gusts_10m:[35]}};}
      return {ok:true,json:async()=>body};
    }};
  vm.createContext(ctx);vm.runInContext(helpers,ctx);
  const out=await ctx.addForecastReasoning(payload,result());
  assert.match(out.html,/Interpreted sailing forecast/);assert.match(out.html,/Model 18 kt/);
  assert.equal(out.reasoning.rows[0].model_mean,18);
  assert.ok(out.html.indexOf('Model 18 kt')<out.html.indexOf('chart-marker'));
  assert.ok(out.html.indexOf('chart-marker')<out.html.indexOf('Interpreted sailing forecast'));
  assert.ok(out.html.indexOf('Interpreted sailing forecast')<out.html.indexOf('<footer'));
  assert.ok(!out.html.includes('<details class="baseline-forecast">'));
  assert.match(out.html,/<h2>Venue Effects<\/h2><div class="browser-venue-effects">/);
  assert.match(out.html,/Original venue note/);
  assert.ok(out.html.indexOf('Terrain and geography assessment')<out.html.indexOf('chart-marker'));
  if(failServices)assert.match(out.html,/DEM heights unavailable/);else assert.match(out.html,/highest sampled upwind elevation/);
  assert.match(out.html,/What this sounding means/);
  assert.match(out.html,/Reading the Skew-T: what the lines mean/);
  if(failServices){assert.equal(out.reasoning.rows[0].uplift,0);assert.ok(out.reasoning.limitations.length>=2);}
  else {assert.ok(out.reasoning.rows[0].uplift>0);assert.equal(urls.length,localPack?1:3);}
  if(localPack){assert.ok(!urls.some(url=>url.includes('overpass')||url.includes('/elevation?')));assert.match(out.html,/Local test terrain/);assert.match(out.html,/water fetch/);}
  const legacy={html:'old backend'};assert.equal(await ctx.addForecastReasoning(payload,legacy),legacy);
}
(async()=>{
  await run(false);console.log('PASS web integration: same-model reference, terrain, measured water and report insertion');
  await run(true);console.log('PASS web integration: service outages retain baseline and disclose missing evidence');
  const pack={type:'FeatureCollection',version:1,name:'Synthetic local test pack',source:'Synthetic test water',source_date:'2026-11-27',bbox:[-3,50,-1,52],coverage_complete:true,
    features:[{type:'Feature',properties:{kind:'water'},geometry:{type:'Polygon',coordinates:[[[-3,50],[-1,50],[-1,52],[-3,52],[-3,50]]]}}],
    elevation_grid:{bbox:[-3,50,-1,52],width:2,height:2,values:[0,0,0,0],source:'Local test terrain'}};
  await run(false,BrowserGeography.validate(pack));console.log('PASS web integration: imported water mask and terrain work without elevation or Overpass requests');
})().catch(error=>{console.error(error);process.exitCode=1;});
