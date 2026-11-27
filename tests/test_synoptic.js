const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),S=require('../web/synoptic.js');
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
test('start hour is converted from London summer time to UTC',()=>assert.equal(new Date(S.localEpoch('2026-07-01',10,'Europe/London')).toISOString(),'2026-07-01T09:00:00.000Z'));
test('London winter time and New York date rollover are independent of browser timezone',()=>{assert.equal(new Date(S.localEpoch('2026-11-27',10,'Europe/London')).toISOString(),'2026-11-27T10:00:00.000Z');assert.equal(new Date(S.localEpoch('2026-11-27',23,'America/New_York')).toISOString(),'2026-11-28T04:00:00.000Z');});
test('targets include every requested day across year boundary',()=>assert.deepEqual(S.targets({date:'2026-12-31',days:3,hour:10,timezone:'UTC'}).map(t=>t.date),['2026-12-31','2027-01-01','2027-01-02']));
const now=Date.parse('2026-11-27T10:00Z'),target=Date.parse('2026-11-28T10:00Z');
test('nearest valid time is preferred, then latest cycle',()=>{const c=S.candidates(target,now);assert.equal(c[0].valid,Date.parse('2026-11-28T12:00Z'));assert.equal(c[0].lead,36);assert.match(c[0].url,/2026-11-27T0000\/FSXX00T_36.gif$/);assert.ok(c.every(c=>c.delta<=12*3600000&&c.lead<=120));});
test('afternoon chart filenames use the 12 UTC cycle',()=>assert.ok(S.candidates(target,now).some(c=>c.url.endsWith('2026-11-26T1200/FSXX12T_48.gif'))));
test('historical and beyond-range dates cannot become latest charts',()=>{assert.deepEqual(S.candidates(Date.parse('2025-11-27T10:00Z'),now),[]);assert.deepEqual(S.candidates(Date.parse('2026-12-10T10:00Z'),now),[]);});
test('fallback timezone is explicitly UTC, never local browser timezone',()=>assert.equal(new Date(S.targets({date:'2026-11-27',days:1,hour:10})[0].epoch).toISOString(),'2026-11-27T10:00:00.000Z'));
test('automatic report contains standalone selector and pinned generation time',()=>{const h=S.report({date:'2026-11-27',days:2,hour:10,timezone:'UTC'});assert.match(h,/generated_at_epoch/);assert.match(h,/document.currentScript.parentElement/);assert.equal((h.match(/<\/script>/g)||[]).length,1);});
test('config is escaped before embedding in an inline script',()=>{const h=S.report({date:'</script><img src=x>'});assert.equal((h.match(/<\/script>/g)||[]).length,1);assert.ok(!h.includes('<img src=x>'));});
(async()=>{
 let calls=0;const found=await S.select(target,now,async url=>{calls++;return url.includes('2026-11-26T1200')?{test:true}:null;},new Map());assert.match(found.chart.url,/2026-11-26T1200/);console.log('PASS missing new cycle falls back to a verified earlier-cycle chart');count++;
 const noChart=await S.select(target,now,async()=>null,new Map());assert.equal(noChart,null);console.log('PASS no image available means no substitute chart');count++;
 // Confirm the real report renderer uses API timezone and selected range.
 const source=fs.readFileSync('web/app.js','utf8');const ctx={Synoptic:S,escapeHtml:s=>s};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function renderSynopticChartSection('),source.indexOf('function render925Table(')),ctx);
 const h=ctx.renderSynopticChartSection({synoptic_chart_url:'auto',forecast_date:'2026-11-27',forecast_days:3,start_hour:9,source_hours:[{grid_timezone:'Europe/London'}],venue:{timezone:'auto'}});assert.match(h,/"days":3/);assert.match(h,/"hour":9/);assert.match(h,/"timezone":"Europe\/London"/);assert.equal(ctx.renderSynopticChartSection({synoptic_chart_url:''}),'');console.log('PASS browser rendering links forecast date, duration, start hour and model timezone');count++;
 console.log(count+' synoptic cases passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
