const assert=require('node:assert/strict');
require('../web/sounding.js');const Story=require('../web/forecast_story.js'),R=require('../web/reasoning.js');
function fixture(){
  const levels=[
    {pressure_hpa:1010,temperature_c:12,relative_humidity_pct:85,wind_speed_kt:18,wind_direction_deg:170,geopotential_height_m:0,is_surface:true},
    {pressure_hpa:1000,temperature_c:11.7,relative_humidity_pct:85,wind_speed_kt:25,wind_direction_deg:175,geopotential_height_m:100},
    {pressure_hpa:975,temperature_c:10,relative_humidity_pct:85,wind_speed_kt:35,wind_direction_deg:195,geopotential_height_m:300},
    {pressure_hpa:950,temperature_c:8,relative_humidity_pct:80,wind_speed_kt:40,wind_direction_deg:210,geopotential_height_m:500},
    {pressure_hpa:500,temperature_c:-25,relative_humidity_pct:50,geopotential_height_m:5500},
    {pressure_hpa:300,temperature_c:-50,relative_humidity_pct:50,geopotential_height_m:9000}];
  return {model:'ukmo_uk_deterministic_2km',hours:[9,12,15].map((h,i)=>({time_text:`2026-11-27T${String(h).padStart(2,'0')}:00`,wind_speed_10m:18,wind_direction_10m:170,wind_gust_10m:25,sea_level_pressure:1010,precipitation:0})),
    profiles:[9,12,15].map(h=>({key:`2026-11-27T${String(h).padStart(2,'0')}:00`,model_name:'ukmo_uk_deterministic_2km',water_temperature_c:11.5,levels:structuredClone(levels)})),
    terrain:{origin_elevation_m:0,features_available:true,features:[],samples:[{bearing_deg:170,distance_nm:2,elevation_m:100}]}};
}
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const text=story=>[story.overview,...story.days.flatMap(d=>d.sections.flatMap(s=>s.paragraphs)),...story.model,...story.caveats].join(' ');
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
test('sounding story explains lines and precedes 10 m numbers',()=>{
  const result=R.analyze(fixture()),html=R.render(result,escape);
  assert.match(html,/Red and blue/);assert.match(html,/Dashed purple/);assert.match(html,/pocket of air/);
  assert.ok(html.indexOf('What changes through the day')<html.indexOf('Now compare that with the 10 m wind forecast'));
  const main=html.split('<details class="technical-forecast">')[0];
  assert.ok(!main.includes('Richardson'));assert.ok(!main.includes('Deterministic evidence rules'));
  assert.match(main,/Morning/);assert.match(main,/Midday/);assert.match(main,/Afternoon/);
});
test('weakening lid is described as a trend, not just separate snapshots',()=>{
  const x=fixture();x.profiles[0].levels[1].temperature_c=14;
  assert.match(R.analyze(x).narrative.overview,/becomes weaker/);
});
test('stable air does not promise wind aloft will reach water',()=>{
  const x=fixture();x.profiles.forEach(p=>{p.levels[1].temperature_c=15;});
  const story=R.analyze(x).narrative;assert.match(story.overview,/stable lid/);
  assert.match(text(story),/hold back its transfer to the water/);
});
test('missing water temperature cannot become near-neutral water',()=>{
  const x=fixture();x.profiles.forEach(p=>p.water_temperature_c=null);
  const prose=text(R.analyze(x).narrative);assert.match(prose,/Water temperature is missing/);
  assert.ok(!prose.includes('Air and water temperatures are very similar'));
});
test('missing soundings cannot produce invented column movement',()=>{
  const x=fixture();x.profiles=[];const story=R.analyze(x).narrative;
  assert.match(story.overview,/no usable soundings/);assert.ok(!text(story).includes('Some of the lower air looks able to mix'));
});
test('upper drying is not described as a confirmed front or rain clearing',()=>{
  const x=fixture();x.profiles[0].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=90);
  x.profiles[2].levels.filter(l=>l.pressure_hpa<=500).forEach(l=>l.relative_humidity_pct=20);
  const prose=text(R.analyze(x).narrative);assert.match(prose,/do not establish an approaching front/);
  assert.match(prose,/does not by itself mean rain will stop/);
});
test('one sounding is explicitly a snapshot',()=>{
  const x=fixture();x.profiles=[x.profiles[1]];
  assert.match(text(R.analyze(x).narrative),/snapshot, not evidence/);
});
test('named terrain is escaped in the plain forecast',()=>{
  const x=fixture();x.terrain.features=[{bearing_deg:170,distance_nm:1,name:'<script>Island</script>',kind:'island'}];
  const html=R.render(R.analyze(x),escape);assert.ok(!html.includes('<script>Island'));
  assert.match(html,/&lt;script&gt;Island/);
});
test('reference story uses only matching times and discloses unconfirmed exposure',()=>{
  const x=fixture();x.reference={model:x.model,confirmed_exposed:false,hours:[{...x.hours[1],wind_speed_10m:27},{...x.hours[1],time_text:'2026-11-27T23:00',wind_speed_10m:99}]};
  const prose=text(R.analyze(x).narrative);assert.match(prose,/about 27 knots/);assert.ok(!prose.includes('99'));
  assert.match(prose,/exposure has not been confirmed/);
});
test('measured water is not labelled as model sea temperature in plot explanation',()=>{
  const x=fixture(),p=x.profiles[1];p.water_temperature_source='measured';
  assert.ok(!Story.explainProfile(p).join(' ').includes('This uses model sea temperature'));
});
test('lower red-blue spacing is interpreted rather than just defined',()=>{
  const x=fixture();x.profiles.forEach(p=>p.levels.filter(l=>l.pressure_hpa>=950).forEach(l=>l.relative_humidity_pct=98));
  const prose=text(R.analyze(x).narrative);assert.match(prose,/come close together at some lower levels/);
  assert.match(prose,/cannot locate a precise cloud layer/);
});
test('wind-direction changes explain changing upwind shelter',()=>{
  const x=fixture();x.hours[2].wind_direction_10m=215;x.terrain.samples.push({bearing_deg:215,distance_nm:2,elevation_m:100});
  assert.match(text(R.analyze(x).narrative),/puts different land upwind/);
});
test('missing model gust is described plainly',()=>{
  const x=fixture();x.hours.forEach(h=>h.wind_gust_10m=null);
  assert.match(text(R.analyze(x).narrative),/model gust forecast is unavailable/);
});
console.log(`${count} plain-language forecast cases passed`);
