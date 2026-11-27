/* Date-pinned Met Office charts. Image loading works without cross-origin fetch.
 * The documented public page links date/cycle/lead URLs. Existence is checked
 * before showing a chart; unpublished or missing cycles are never guessed valid.
 */
function createSynopticEngine() {
  const SOURCE='https://weather.metoffice.gov.uk/maps-and-charts/surface-pressure';
  const BASE='https://data.consumer-digital.api.metoffice.gov.uk/v1/surface-pressure/colour/';
  const HOUR=3600000;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function zoneName(zone) {
    if(typeof zone!=='string'||!zone||zone==='auto')return 'UTC';
    try {new Intl.DateTimeFormat('en',{timeZone:zone}).format();return zone;}catch(_){return 'UTC';}
  }
  function localEpoch(date,hour,zone) {
    const target=Date.parse(date+'T'+String(hour).padStart(2,'0')+':00:00Z');
    if(!Number.isFinite(target))throw Error('Invalid forecast date.');
    const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zoneName(zone),year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    let value=target;
    for(let i=0;i<4;i++) {
      const p=Object.fromEntries(fmt.formatToParts(new Date(value)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
      const displayed=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
      const change=target-displayed;value+=change;if(change===0)return value;
    }
    throw Error('Start hour is ambiguous or unavailable at a daylight-saving transition.');
  }
  const utc=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
  function targets(config) {
    const days=Math.max(1,Math.min(5,Number(config.days)||1)),hour=Number(config.hour);
    if(!Number.isInteger(hour)||hour<0||hour>23)throw Error('Invalid forecast start hour.');
    return Array.from({length:days},(_,i)=>{const date=new Date(Date.parse(config.date+'T00:00:00Z')+i*24*HOUR).toISOString().slice(0,10);return {date,hour,epoch:localEpoch(date,hour,config.timezone)};});
  }
  function candidates(target,now=Date.now()) {
    if(target<now-24*HOUR)return [];
    const latest=Math.floor(now/(12*HOUR))*12*HOUR,list=[];
    for(let back=0;back<=24;back+=12) {
      const cycle=latest-back*HOUR,stamp=new Date(cycle).toISOString(),cycleHour=stamp.slice(11,13);
      for(let lead=0;lead<=120;lead+=12) {
        const valid=cycle+lead*HOUR,delta=Math.abs(valid-target);
        if(delta>12*HOUR)continue;
        const path=stamp.slice(0,10)+'T'+cycleHour+'00/FSXX'+cycleHour+'T_'+String(lead).padStart(2,'0')+'.gif';
        list.push({url:BASE+path,cycle,valid,lead,offset_hours:(valid-target)/HOUR,delta});
      }
    }
    return list.sort((a,b)=>a.delta-b.delta||b.cycle-a.cycle||a.valid-b.valid);
  }
  function loadImage(url,timeout=5000) {
    return new Promise(resolve=>{
      const img=new Image();let done=false;
      const finish=ok=>{if(done)return;done=true;clearTimeout(timer);img.onload=null;img.onerror=null;if(!ok)img.removeAttribute('src');resolve(ok?img:null);};
      const timer=setTimeout(()=>finish(false),timeout);img.onload=()=>finish(img.naturalWidth>1);img.onerror=()=>finish(false);
      img.referrerPolicy='no-referrer';img.src=url;
    });
  }
  async function select(target,now,loader,cache) {
    const choices=candidates(target,now);
    // Only the newest few cycles and charts within twelve hours are eligible.
    // Probe in small parallel groups so unavailable cycles do not stall printing.
    for(let i=0;i<choices.length;i+=3) {
      const group=choices.slice(i,i+3);
      const results=await Promise.all(group.map(async chart=>{
        if(!cache.has(chart.url))cache.set(chart.url,loader(chart.url));
        return {chart,image:await cache.get(chart.url)};
      }));
      const found=results.find(result=>result.image);if(found)return found;
    }
    return null;
  }
  async function mount(root,config,options={}) {
    const now=options.now??config.generated_at_epoch??Date.now(),loader=options.loader||loadImage,cache=new Map();
    let slots;
    try {slots=targets(config);}catch(error){root.insertAdjacentHTML('beforeend','<p>'+esc(error.message)+'</p>');root.dataset.synopticState='ready';return;}
    root.dataset.synopticState='loading';
    const timezone=zoneName(config.timezone);
    const intro=document.createElement('p');intro.className='map-caption';
    intro.textContent='Charts are matched to each forecast day at the selected start hour ('+timezone+'). Closest available valid time within 12 hours; dated URLs stay pinned to the chart run. '+(timezone!==config.timezone?'Forecast timezone was unavailable; UTC is used.':'');root.appendChild(intro);
    const panels=slots.map(slot=>{const panel=document.createElement('div');panel.className='synoptic-day';panel.innerHTML='<h3>'+esc(slot.date)+' - requested '+String(slot.hour).padStart(2,'0')+':00 '+esc(timezone)+'</h3><p class="synoptic-chart-status">Finding a published chart for '+esc(utc(slot.epoch))+'...</p>';root.appendChild(panel);return panel;});
    await Promise.all(slots.map(async(slot,index)=>{
      const panel=panels[index],status=panel.querySelector('.synoptic-chart-status');
      try {
        const result=await select(slot.epoch,now,loader,cache);
        if(!result) {status.textContent='No published chart could be loaded within 12 hours of this start time. The date may be outside the available forecast range, historical, or the chart service may be unavailable. No latest-chart substitute is shown.';return;}
        const {chart,image}=result,display=image.cloneNode();display.className='synoptic-image';display.alt='Met Office surface pressure chart valid '+utc(chart.valid);panel.appendChild(display);
        const difference=chart.offset_hours===0?'Exact start-time match.':Math.abs(chart.offset_hours).toFixed(1)+' hours '+(chart.offset_hours>0?'after':'before')+' the requested start.';
        status.textContent='Valid '+utc(chart.valid)+'; chart run '+utc(chart.cycle)+'; T+'+chart.lead+' hours. '+difference;
        const link=document.createElement('a');link.href=chart.url;link.target='_blank';link.rel='noreferrer';link.textContent='Open this dated chart';panel.appendChild(link);
      }catch(_){status.textContent='Chart service unavailable for this date. No latest-chart substitute is shown.';}
    }));
    const source=document.createElement('p');source.className='map-caption';source.innerHTML='Source: <a href="'+SOURCE+'" target="_blank" rel="noreferrer">Met Office surface pressure charts</a>. Charts cover the North Atlantic and Europe. Availability is checked when the report opens.';root.appendChild(source);root.dataset.synopticState='ready';
  }
  return {targets,candidates,localEpoch,select,mount};
}
const Synoptic=createSynopticEngine();
Synoptic.report=function(config) {
  const json=JSON.stringify({generated_at_epoch:Date.now(),...config}).replace(/</g,'\\u003c');
  return '<section class="panel synoptic-auto"><h2>Synoptic Charts - matched to forecast dates</h2><script>('+createSynopticEngine.toString()+')().mount(document.currentScript.parentElement,'+json+');</script></section>';
};
globalThis.Synoptic=Synoptic;
if(typeof module!=='undefined')module.exports=Synoptic;
