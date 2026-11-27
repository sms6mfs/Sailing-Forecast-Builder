const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const G=require('../web/geography.js'),R=require('../web/reasoning.js');
const source=fs.readFileSync('web/app.js','utf8');
const handler=source.slice(source.indexOf('let geographyDownloadUrl='),source.indexOf('function renderGeographyPack('));
const origin={latitude:50.703,longitude:-1.9765};
const terrain={location:origin,origin_elevation_m:0,elevation_source:'Test DEM source',samples:[{...R.destination(origin.latitude,origin.longitude,180,1),bearing_deg:180,distance_nm:1,elevation_m:135}],warnings:['Mapping service unavailable'],geography:null};
async function run({cached=true,missing=false,invalid=false}={}) {
  let fetches=0,clicks=0,blob=null;const urls=[],revoked=[];
  const button={disabled:false},link={hidden:true,click(){clicks++;}};
  const context={BrowserGeography:G,courseLatitude:{value:''},courseLongitude:{value:''},venueLatitude:{value:invalid?'':String(origin.latitude)},venueLongitude:{value:String(origin.longitude)},
    geographyStatus:{},statusEl:{},lastTerrainResult:cached?structuredClone(terrain):null,Blob,
    document:{querySelector:selector=>({'#geography-export':button,'#geography-download-link':link,'#course-water':{checked:true}})[selector]},
    URL:{createObjectURL:b=>{blob=b;const url='blob:test'+urls.length;urls.push(url);return url;},revokeObjectURL:url=>revoked.push(url)},
    fetchReasoningTerrain:async location=>{fetches++;assert.equal(location.latitude,origin.latitude);return missing?{location,warnings:['Both services offline'],samples:[]}:structuredClone(terrain);}};
  button.addEventListener=()=>{};vm.createContext(context);vm.runInContext(handler,context);
  await context.downloadGeographySnapshot();assert.equal(button.disabled,false);
  if(missing||invalid) {assert.equal(clicks,0);assert.equal(link.hidden,true);assert.match(context.statusEl.textContent,/Snapshot not downloaded/);if(missing)assert.match(context.statusEl.textContent,/Both services offline/);return;}
  assert.equal(fetches,cached?0:1);assert.equal(clicks,1);assert.equal(link.hidden,false);assert.equal(link.href,'blob:test0');assert.match(context.geographyStatus.textContent,/DEM-only/);
  const pack=G.validate(JSON.parse(await blob.text()));assert.equal(pack.elevation_samples.length,2);assert.equal(pack.features.length,0);assert.equal(pack.coverage_complete,false);assert.equal(G.elevation(pack,[origin.longitude,origin.latitude]),0);
  assert.equal(G.elevation(pack,[origin.longitude+.01,origin.latitude]),null);
  // A second click replaces the URL; the current one remains alive for a manual save.
  await context.downloadGeographySnapshot();assert.deepEqual(revoked,['blob:test0']);
}
(async()=>{
 await run();console.log('PASS snapshot download: cached DEM survives unavailable shoreline and stays manually saveable');
 await run({cached:false});console.log('PASS snapshot download: fetches geography before any forecast');
 await run({cached:false,missing:true});console.log('PASS snapshot download: complete outage explains why no file is available');
 await run({invalid:true});console.log('PASS snapshot download: missing location gives visible feedback');
 const notes=R.venueEffects(terrain,[{time_text:'2026-11-27T12:00',wind_direction_10m:180}]).join(' ');
 assert.match(notes,/135 m above the course/);assert.match(notes,/turbulent wake/);assert.match(notes,/geometry are unavailable/);assert.match(notes,/Mapping service unavailable/);
 console.log('PASS Venue Effects: actual upwind relief, likely effects and missing mapping are visible');
})().catch(error=>{console.error(error);process.exitCode=1;});
