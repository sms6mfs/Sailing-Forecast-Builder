const assert=require('node:assert/strict');
require('../web/sounding.js');
const R=require('../web/reasoning.js');
const clone=x=>JSON.parse(JSON.stringify(x));
function profile(hour=12) {
  return {key:`2026-11-27T${hour}:00`,model_name:'ukmo_uk_deterministic_2km',water_temperature_c:11.5,levels:[
    {pressure_hpa:1010,temperature_c:12,relative_humidity_pct:85,wind_speed_kt:18,wind_direction_deg:170,geopotential_height_m:0,is_surface:true},
    {pressure_hpa:1000,temperature_c:11.7,relative_humidity_pct:85,wind_speed_kt:25,wind_direction_deg:175,geopotential_height_m:100},
    {pressure_hpa:975,temperature_c:10,relative_humidity_pct:85,wind_speed_kt:35,wind_direction_deg:195,geopotential_height_m:300},
    {pressure_hpa:950,temperature_c:8,relative_humidity_pct:80,wind_speed_kt:40,wind_direction_deg:210,geopotential_height_m:500},
    {pressure_hpa:500,temperature_c:-25,relative_humidity_pct:50,geopotential_height_m:5500},
    {pressure_hpa:300,temperature_c:-50,relative_humidity_pct:50,geopotential_height_m:9000},
  ]};
}
function fixture() {
  return {model:'ukmo_uk_deterministic_2km',hours:[{time_text:'2026-11-27T12:00',wind_speed_10m:18,wind_direction_10m:170,wind_gust_10m:25,sea_level_pressure:1005,precipitation:0.2}],
    profiles:[profile()],model_runs:[],terrain:{origin_elevation_m:0,features_available:true,features:[],samples:[{bearing_deg:170,distance_nm:2,elevation_m:0}]},
    reference:{model:'ukmo_uk_deterministic_2km',confirmed_exposed:true,distance_km:10,same_grid_cell:false,latitude:50.6,longitude:-1.98,label:'Exposed reference',hours:[{time_text:'2026-11-27T12:00',wind_speed_10m:27,wind_direction_10m:175,wind_gust_10m:35}]}};
}
let cases=0;
function test(name,fn){fn();cases++;console.log('PASS '+name);}
test('supported recovery scenario retains baseline and caps uplift',()=>{
  const input=fixture(), r=R.analyze(input).rows[0];
  assert.ok(r.uplift>0&&r.uplift<=4);
  assert.ok(r.working_low<=18&&r.working_high>18&&r.working_high<=35);
  assert.equal(r.model_mean,18);assert.equal(r.planning_gust_high,35);
  assert.match(r.confidence,/Low/);assert.equal(input.hours[0].wind_speed_10m,18);
});
for(const [name,change] of [
  ['no reference',x=>x.reference=null],['unconfirmed exposure',x=>x.reference.confirmed_exposed=false],
  ['same grid cell',x=>x.reference.same_grid_cell=true],['unknown grid cell',x=>x.reference.same_grid_cell=null],
  ['different reference model',x=>x.reference.model='gfs_seamless'],['different sounding model',x=>x.profiles[0].model_name='ecmwf_ifs025'],
  ['missing terrain',x=>x.terrain=null],['warm air over cool water',x=>x.profiles[0].water_temperature_c=5],
  ['misaligned reference wind',x=>x.reference.hours[0].wind_direction_10m=250],
  ['missing humidity',x=>x.profiles[0].levels.forEach(l=>l.relative_humidity_pct=null)],
  ['missing heights',x=>x.profiles[0].levels.forEach(l=>l.geopotential_height_m=null)],
  ['wrong reference valid time',x=>x.reference.hours[0].time_text='2026-11-27T13:00'],
  ['old sounding',x=>x.profiles[0].key='2026-11-27T09:00'],
  ['strong inversion',x=>x.profiles[0].levels[1].temperature_c=15],
  ['large model disagreement',x=>x.model_runs=[{hours:[{...x.hours[0],wind_speed_10m:10}]},{hours:[{...x.hours[0],wind_speed_10m:25}]}]],
])test(name+' blocks uplift',()=>{const x=fixture();change(x);assert.equal(R.analyze(x).rows[0].uplift,0);});
test('upwind rough terrain reduces recovery and identifies wake',()=>{
  const x=fixture(),base=R.analyze(x).rows[0].uplift;
  x.terrain.samples[0].elevation_m=100;
  const r=R.analyze(x).rows[0];assert.ok(r.uplift<base);assert.equal(r.terrain_wake,true);
});
test('wind from 350 degrees includes northward terrain across 0 degrees',()=>{
  const x=fixture();x.terrain.samples[0].bearing_deg=10;x.terrain.samples[0].elevation_m=100;
  assert.equal(R.terrainAt(x.terrain,350).wake,true);
  assert.equal(R.terrainAt(x.terrain,170).wake,false);
});
test('upper drying alone is not a frontal approach',()=>{
  const x=fixture();x.hours=[9,12,15].map(h=>({...x.hours[0],time_text:`2026-11-27T${h.toString().padStart(2,'0')}:00`}));
  x.profiles=[profile('09'),profile(12),profile(15)];
  x.profiles[0].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=90);
  x.profiles[2].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=20);
  const day=R.analyze(x).evolution[0];assert.equal(day.drying,true);assert.ok(!day.hypotheses.some(s=>s.startsWith('Possible approaching')));
});
test('pressure fall plus increasing rain supports a qualified frontal hypothesis',()=>{
  const x=fixture();x.hours=[9,12,15].map((h,i)=>({...x.hours[0],time_text:`2026-11-27T${h.toString().padStart(2,'0')}:00`,sea_level_pressure:1010-i*2,precipitation:i*0.5}));
  x.profiles=[profile('09'),profile(12),profile(15)];
  assert.ok(R.analyze(x).evolution[0].hypotheses.some(s=>s.startsWith('Possible approaching')));
});
test('soundings from another date cannot supply a trend or hour adjustment',()=>{
  const x=fixture();x.profiles[0].key='2026-11-26T12:00';
  assert.equal(R.analyze(x).rows[0].uplift,0);assert.match(R.analyze(x).evolution[0].evidence[0],/Insufficient/);
});
test('missing data produces limitations rather than fabricated numbers',()=>{
  const r=R.analyze({hours:[],profiles:[]});assert.equal(r.rows.length,0);assert.match(r.summary,/Insufficient/);
});
test('local timestamps do not depend on browser timezone',()=>{
  assert.equal(R.nearby([{key:'2026-11-27T12:00'}],{time_text:'2026-11-27T12:00'},0).key,'2026-11-27T12:00');
});
test('HTML output escapes feature names and warnings',()=>{
  const x=fixture();x.warnings=['<script>alert(1)</script>'];
  const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const html=R.render(R.analyze(x),escape);assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
});
test('terrain scan respects the elevation API 100-point batch limit',()=>{
  const points=R.terrainPoints(50.703,-1.9765);assert.equal(points.length,81);assert.ok(points.every(p=>Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180));
});
if(process.argv.includes('--demo')){
  const fs=require('fs'),x=fixture();
  x.hours=[9,12,15].map((h,i)=>({...x.hours[0],time_text:`2026-11-27T${h.toString().padStart(2,'0')}:00`,sea_level_pressure:1010-i*2,precipitation:i*0.5}));
  x.reference.hours=x.hours.map(h=>({...h,wind_speed_10m:27,wind_direction_10m:175,wind_gust_10m:35}));
  x.profiles=[profile('09'),profile(12),profile(15)];
  x.profiles[0].levels[1].temperature_c=14;
  x.profiles[0].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=90);
  x.profiles[2].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=20);
  const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const html='<!doctype html><meta charset="utf-8"><title>Reasoning demonstration</title><style>body{max-width:1080px;margin:24px auto;font:15px Arial;line-height:1.45}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px;text-align:left}.map-caption{font-size:12px;color:#52616b}details{margin:12px 0}summary{cursor:pointer;font-weight:bold}li{margin-bottom:6px}</style><h1>Forecast reasoning demonstration</h1><p>Synthetic scenario for testing; not a live forecast.</p>'+R.render(R.analyze(x),escape);
  fs.writeFileSync('reports/reasoning_demo.html',html);
}
console.log(`${cases} reasoning cases passed`);
