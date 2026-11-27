// BEGIN GENERATED SOUNDING ENGINE
(function () {
/* Skew-T/log-P, hPa/C/kt. Keep thermodynamics aligned with sounding.py.
 * Moist lapse: MetPy pressure-coordinate pseudoadiabatic equation, RK4.
 * LCL: Bolton approximation. No CAPE/CIN from sparse model levels.
 */
const Sounding = (() => {
  const kappa = 287.05 / 1004;
  function dewpoint(t, rh) {
    if (t == null || rh == null || !(rh > 0 && rh <= 100)) return null;
    const g = Math.log(rh / 100) + 17.67 * t / (243.5 + t);
    return 243.5 * g / (17.67 - g);
  }
  function mixingTemperature(r, p) {
    const g = Math.log(r * p / (0.622 + r) / 6.112);
    return 243.5 * g / (17.67 - g);
  }
  function moistTemperature(t, p0, p1) {
    const n = Math.max(1, Math.ceil(Math.abs(p1 - p0) / 2)), h = (p1 - p0) / n;
    let tk = t + 273.15;
    const slope = (p, k) => {
      const e = 6.112 * Math.exp(17.67 * (k - 273.15) / (k - 29.65));
      const r = 0.622 * e / Math.max(0.1, p - e);
      return (287.05 * k + 2.5e6 * r) / (1004 + 2.5e6 ** 2 * r * 0.622 / (287.05 * k * k)) / p;
    };
    for (let i = 0; i < n; i++) {
      const p = p0 + i * h, a = slope(p, tk), b = slope(p + h / 2, tk + h * a / 2);
      const c = slope(p + h / 2, tk + h * b / 2), d = slope(p + h, tk + h * c);
      tk += h * (a + 2*b + 2*c + d) / 6;
    }
    return tk - 273.15;
  }
  function parcel(levels) {
    const valid = levels.filter(l => dewpoint(l.temperature_c, l.relative_humidity_pct) != null).sort((a,b) => b.pressure_hpa-a.pressure_hpa);
    if (!valid.length) return null;
    const base = valid[0], t = base.temperature_c + 273.15;
    const td = dewpoint(base.temperature_c, base.relative_humidity_pct) + 273.15;
    const tl = 1 / (1 / (td - 56) + Math.log(t / td) / 800) + 56;
    const pl = base.pressure_hpa * (tl / t) ** (1 / kappa);
    const pressures = [base.pressure_hpa, pl];
    for (let p=100; p<=1050; p+=5) pressures.push(p);
    const points = [...new Set(pressures)].sort((a,b)=>b-a).filter(p=>p>=100 && p<=base.pressure_hpa).map(p=>[
      p>=pl ? t*(p/base.pressure_hpa)**kappa-273.15 : moistTemperature(tl-273.15,pl,p), p,
    ]);
    return {points, base, lcl_pressure:pl, lcl_temperature:tl-273.15, lcl_agl:Math.max(0,125*(t-td))};
  }
  function notes(profile) {
    const levels = [...profile.levels].sort((a,b)=>b.pressure_hpa-a.pressure_hpa), result=[];
    const lifted=parcel(levels);
    if (lifted) result.push(`Parcel starts at ${lifted.base.pressure_hpa} hPa. Approximate LCL ${lifted.lcl_pressure.toFixed(0)} hPa, about ${lifted.lcl_agl.toFixed(0)} m above the parcel origin; a cloud-base guide if air is lifted, not a cloud forecast.`);
    const thermal=levels.filter(l=>l.temperature_c!=null && l.pressure_hpa>=700);
    const index=thermal.findIndex((l,i)=>i>0 && l.temperature_c-thermal[i-1].temperature_c>=0.5);
    if(index>0) {
      const a=thermal[index-1],b=thermal[index];
      result.push(`Low-level inversion: temperature rises ${(b.temperature_c-a.temperature_c).toFixed(1)} C between ${a.pressure_hpa} and ${b.pressure_hpa} hPa. This can restrict vertical mixing and access to stronger winds aloft.`);
    } else if(thermal.length>=2) result.push('No inversion of at least 0.5 C is resolved between the available levels below 700 hPa; thinner stable layers may be missed.');
    if(thermal.length<2) result.push("Insufficient low-level temperature data to assess inversions.");
    const winds=levels.filter(l=>l.wind_speed_kt!=null && l.wind_direction_deg!=null && l.pressure_hpa>=850);
    if(winds.length>=2) {
      const a=winds[0], b=winds[winds.length-1], turn=(b.wind_direction_deg-a.wind_direction_deg+540)%360-180;
      result.push(`Wind from ${a.pressure_hpa} to ${b.pressure_hpa} hPa: ${a.wind_speed_kt.toFixed(0)} to ${b.wind_speed_kt.toFixed(0)} kt, turning ${Math.abs(turn).toFixed(0)} degrees ${turn>=0?'clockwise':'anticlockwise'}. Mixing may transfer some momentum downward; this does not predict a surface shift by itself.`);
    }
    const d=diagnostics(profile);
    if(d.tcon_c!=null) result.push(`Convective temperature about ${d.tcon_c.toFixed(1)} C; CCL ${d.ccl_pressure.toFixed(0)} hPa (${d.ccl_agl==null?'height unavailable':d.ccl_agl.toFixed(0)+' m above parcel origin'}). A falling CCL alone does not establish stronger turbulence.`);
    if(d.upper_rh!=null) result.push(`Mean sampled RH between 500 and 300 hPa: ${d.upper_rh.toFixed(0)}%. Drying needs comparison across time; dryness alone does not identify a front or predict rain ending.`);
    if(d.marine_delta!=null) result.push(`Air minus water temperature ${d.marine_delta.toFixed(1)} C: ${d.marine_delta>0.5?'stable':d.marine_delta< -0.5?'unstable':'near neutral'} marine surface tendency. This is a proxy, not a heat-flux or turbulence measurement; model sea temperature may not represent shallow harbour water.`);
    if(d.ri_layers.length) {
      const low=d.ri_layers.reduce((a,b)=>a.ri<b.ri?a:b);
      result.push(`Lowest resolved low-level layer Richardson estimate ${low.ri.toFixed(2)} across ${low.lower_m.toFixed(0)}-${low.upper_m.toFixed(0)} m above parcel origin. Negative suggests buoyant instability; 0-0.25 can favour shear instability. These are finite-layer estimates, not resolved gradient Ri or proof of turbulence.`);
    }
    result.push('Model sounding with sparse vertical levels. Parcel ascent assumes no entrainment and liquid-water saturation; CAPE/CIN and storm severity are not diagnosed here. No automatic mean-wind or gust uplift is applied from these diagnostics.');
    return result;
  }
  function diagnostics(profile) {
    const levels=[...profile.levels].sort((a,b)=>b.pressure_hpa-a.pressure_hpa), lifted=parcel(levels);
    const d={tcon_c:null,ccl_pressure:null,ccl_agl:null,upper_rh:null,marine_delta:null,ri_layers:[]};
    if(!lifted) return d;
    const base=lifted.base, origin=base.geopotential_height_m, td=dewpoint(base.temperature_c,base.relative_humidity_pct);
    const e=6.112*Math.exp(17.67*td/(td+243.5)), r=0.622*e/(base.pressure_hpa-e);
    if(base.relative_humidity_pct>=99.999){d.tcon_c=base.temperature_c;d.ccl_pressure=base.pressure_hpa;d.ccl_agl=origin==null?null:0;}
    for(let i=0;i<levels.length-1;i++) {
      if(d.ccl_pressure!=null)break;
      const a=levels[i],b=levels[i+1];
      if(a.pressure_hpa>base.pressure_hpa || a.temperature_c==null || b.temperature_c==null)continue;
      const da=a.temperature_c-mixingTemperature(r,a.pressure_hpa), db=b.temperature_c-mixingTemperature(r,b.pressure_hpa);
      if(da>=0 && db<=0) {
        const f=da===db?0:da/(da-db), p=Math.exp(Math.log(a.pressure_hpa)+f*Math.log(b.pressure_hpa/a.pressure_hpa));
        const t=a.temperature_c+f*(b.temperature_c-a.temperature_c);
        d.tcon_c=(t+273.15)*(base.pressure_hpa/p)**kappa-273.15;d.ccl_pressure=p;
        if(origin!=null && a.geopotential_height_m!=null && b.geopotential_height_m!=null)d.ccl_agl=a.geopotential_height_m+f*(b.geopotential_height_m-a.geopotential_height_m)-origin;
        break;
      }
    }
    const humidities=levels.filter(l=>l.pressure_hpa>=300 && l.pressure_hpa<=500 && l.relative_humidity_pct!=null).map(l=>l.relative_humidity_pct);
    if(humidities.length)d.upper_rh=humidities.reduce((a,b)=>a+b,0)/humidities.length;
    if(base.is_surface && profile.water_temperature_c!=null)d.marine_delta=base.temperature_c-profile.water_temperature_c;
    const thetaV=l=>{
      const td=dewpoint(l.temperature_c,l.relative_humidity_pct);if(td==null)return null;
      const e=6.112*Math.exp(17.67*td/(td+243.5)),q=0.622*e/(l.pressure_hpa-0.378*e);
      return (l.temperature_c+273.15)*(1000/l.pressure_hpa)**kappa*(1+0.61*q);
    };
    const uv=l=>{const s=l.wind_speed_kt*0.514444,rad=l.wind_direction_deg*Math.PI/180;return [-s*Math.sin(rad),-s*Math.cos(rad)];};
    for(let i=0;i<levels.length-1;i++) {
      const a=levels[i],b=levels[i+1];
      if(a.is_surface || b.is_surface || origin==null)continue;
      if([a.geopotential_height_m,b.geopotential_height_m,a.wind_speed_kt,b.wind_speed_kt,a.wind_direction_deg,b.wind_direction_deg].some(v=>v==null))continue;
      const dz=b.geopotential_height_m-a.geopotential_height_m;
      if(dz<=0 || b.geopotential_height_m-origin>2000)continue;
      const ta=thetaV(a),tb=thetaV(b);if(ta==null || tb==null)continue;
      const [ua,va]=uv(a),[ub,vb]=uv(b),shear2=(ub-ua)**2+(vb-va)**2;
      if(shear2<1e-6)continue;
      d.ri_layers.push({lower_m:a.geopotential_height_m-origin,upper_m:b.geopotential_height_m-origin,ri:9.80665/((ta+tb)/2)*(tb-ta)*dz/shear2});
    }
    return d;
  }
  function chart(profile, windBarb, escape) {
    const levels=profile.levels.filter(l=>l.pressure_hpa>=100 && l.pressure_hpa<=1050).sort((a,b)=>b.pressure_hpa-a.pressure_hpa);
    const y=p=>38+510*Math.log(p/100)/Math.log(1050/100);
    const x=(t,p)=>70+(t+40)*540/90+(548-y(p))*0.72;
    const path=(points,color,width=1,dash='')=>`<polyline points="${points.map(([t,p])=>`${x(t,p).toFixed(2)},${y(p).toFixed(2)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash}"/>`;
    const parts=[`<rect width="760" height="600" fill="white"/><text x="70" y="20" font-size="13">${escape(profile.time_label)} | ${escape(profile.model_name)} | Skew-T / log-P</text><defs><clipPath id="skewt-clip"><rect x="70" y="38" width="540" height="510"/></clipPath></defs><rect x="70" y="38" width="540" height="510" fill="#fcfdfd" stroke="#aab6bf"/>`];
    const ticks=[1000,925,850,700,600,500,400,300,200,100];
    ticks.forEach(p=>parts.push(`<text x="60" y="${y(p)+4}" text-anchor="end" font-size="12">${p}</text>`));
    for(let t=-40;t<=50;t+=10) parts.push(`<text x="${x(t,1050)}" y="568" text-anchor="middle" font-size="12">${t}</text>`);
    parts.push('<g clip-path="url(#skewt-clip)">');
    const ps=[]; for(let p=1050;p>=100;p-=5) ps.push(p);
    ticks.forEach(p=>parts.push(`<path d="M70 ${y(p)} H610" stroke="#dce3e8"/>`));
    for(let t=-120;t<=50;t+=10) parts.push(path([[t,1050],[t,100]],t===0?'#8ea9bc':'#dce3e8'));
    for(let theta=250;theta<=450;theta+=10) parts.push(path(ps.map(p=>[theta*(p/1000)**kappa-273.15,p]),'#dfc3b3'));
    for(let t=-20;t<=40;t+=5) {
      let temp=t, prev=1050;
      const points=ps.map(p=>{temp=moistTemperature(temp,prev,p);prev=p;return [temp,p];});
      parts.push(path(points,'#bdd8c3'));
    }
    [0.4,1,2,4,8,12,16].forEach(r=>parts.push(path(ps.filter(p=>p>=400).map(p=>[mixingTemperature(r/1000,p),p]),'#b6bb8d',1,'3 4')));
    const lifted=parcel(levels);
    if(lifted) {
      parts.push(path(lifted.points,'#8751a1',2,'7 4'));
      const p=lifted.lcl_pressure;
      if(p>=100 && p<=1050) parts.push(`<circle cx="${x(lifted.lcl_temperature,p)}" cy="${y(p)}" r="4" fill="#8751a1"/><text x="${x(lifted.lcl_temperature,p)+7}" y="${y(p)-6}" font-size="12">LCL</text>`);
    }
    [['#b84b42',l=>l.temperature_c],['#1e6a8d',l=>dewpoint(l.temperature_c,l.relative_humidity_pct)]].forEach(([color,getter])=>{
      let segment=[];
      levels.forEach(l=>{const t=getter(l); if(t==null){if(segment.length)parts.push(path(segment,color,2.8));segment=[];}else segment.push([t,l.pressure_hpa]);});
      if(segment.length)parts.push(path(segment,color,2.8));
    });
    parts.push('</g>');
    let lastWindY=null;
    levels.forEach(l=>{if(l.wind_speed_kt!=null && l.wind_direction_deg!=null){
      const windY=y(l.pressure_hpa);
      if(lastWindY==null || Math.abs(windY-lastWindY)>=24){parts.push(windBarb(665,windY,l.wind_direction_deg,l.wind_speed_kt));lastWindY=windY;}
    }});
    parts.push('<text x="720" y="20" text-anchor="middle" font-size="12">Wind kt</text><text x="12" y="20" font-size="12">hPa</text><text x="340" y="590" text-anchor="middle" font-size="12">Temperature C at 1050 hPa</text>');
    // Distinct IDs matter when several hourly plots are embedded in one report.
    const id='skewt-'+String(profile.key||'profile').replace(/[^a-zA-Z0-9_-]/g,'-');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 600" role="img" aria-label="Skew-T log-pressure sounding">${parts.join('').replaceAll('skewt-clip',id)}</svg>`;
  }
  return {dewpoint, mixingTemperature, moistTemperature, parcel, notes, diagnostics, chart};
})();
globalThis.Sounding = Sounding;
if (typeof module !== 'undefined') module.exports = Sounding;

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

/* Small local geography engine: WGS84 GeoJSON and optional regular elevation grid.
 * Distances use a local tangent plane; intended for harbour-scale (<25 km) scans.
 */
const BrowserGeography = (() => {
  const finite=Number.isFinite, kinds=new Set(['water','land','island','woodland','built-up roughness','shoreline']);
  const rad=Math.PI/180;
  function xy(p,origin) {return [(p[0]-origin.longitude)*111195*Math.cos(origin.latitude*rad),(p[1]-origin.latitude)*111195];}
  function insideRing(p,ring) {
    let yes=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const a=ring[i],b=ring[j];
      if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;
    }
    return yes;
  }
  const polygons=g=>g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
  const contains=(g,p)=>polygons(g).some(rings=>insideRing(p,rings[0])&&!rings.slice(1).some(r=>insideRing(p,r)));
  const lines=g=>g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:polygons(g).flat();
  const inBox=(bbox,p)=>p[0]>=bbox[0]&&p[0]<=bbox[2]&&p[1]>=bbox[1]&&p[1]<=bbox[3];
  function validate(pack) {
    if(pack?.version!==1||pack?.type!=='FeatureCollection'||!Array.isArray(pack.features)||pack.features.length>20000)throw Error('Expected a version 1 geography FeatureCollection (at most 20,000 features).');
    if(!Array.isArray(pack.bbox)||pack.bbox.length!==4||!pack.bbox.every(finite)||pack.bbox[0]>=pack.bbox[2]||pack.bbox[1]>=pack.bbox[3]||pack.bbox[0]<-180||pack.bbox[2]>180||pack.bbox[1]<-85||pack.bbox[3]>85)throw Error('Geography needs a valid WGS84 bbox [west,south,east,north].');
    if(typeof pack.source!=='string'||!pack.source.trim()||typeof pack.source_date!=='string'||!pack.source_date.trim())throw Error('Geography needs source attribution and source_date.');
    let count=0;
    for(const f of pack.features) {
      if(!kinds.has(f.properties?.kind)||!f.geometry||!['Polygon','MultiPolygon','LineString','MultiLineString'].includes(f.geometry.type))throw Error('Unsupported geography kind or geometry.');
      if(['water','land','island','woodland','built-up roughness'].includes(f.properties.kind)&&!polygons(f.geometry).length)throw Error('Area features need Polygon or MultiPolygon geometry.');
      const rings=lines(f.geometry);if(!rings.length)throw Error('Empty geometry.');
      for(const ring of rings) {
        if(!Array.isArray(ring)||ring.length<2)throw Error('Empty geometry line.');
        for(const p of ring)if(!Array.isArray(p)||p.length<2||!finite(p[0])||!finite(p[1])||Math.abs(p[0])>180||Math.abs(p[1])>85)throw Error('Invalid WGS84 coordinate.');
        count+=ring.length;
      }
      for(const poly of polygons(f.geometry))for(const ring of poly)if(ring.length<4||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error('Polygon rings must be closed.');
      if(count>500000)throw Error('Geography exceeds 500,000 vertices; clip it to the venue.');
    }
    if(pack.elevation_samples!==undefined) {
      if(!Array.isArray(pack.elevation_samples)||pack.elevation_samples.length>20000||!pack.elevation_samples.every(p=>finite(p.latitude)&&Math.abs(p.latitude)<=85&&finite(p.longitude)&&Math.abs(p.longitude)<=180&&finite(p.elevation_m)))throw Error('Invalid elevation samples (maximum 20,000 WGS84 points).');
      if(pack.elevation_samples.length&&typeof pack.elevation_samples_source!=='string')throw Error('Elevation samples need source attribution.');
    }
    const g=pack.elevation_grid;
    if(g) {
      if(!Number.isInteger(g.width)||!Number.isInteger(g.height)||g.width<2||g.height<2||g.width*g.height>1000000||!Array.isArray(g.values)||g.values.length!==g.width*g.height||!g.values.every(v=>v===null||finite(v)))throw Error('Invalid elevation grid dimensions or values.');
      if(!Array.isArray(g.bbox)||g.bbox.length!==4||!g.bbox.every(finite)||g.bbox[0]>=g.bbox[2]||g.bbox[1]>=g.bbox[3]||typeof g.source!=='string')throw Error('Elevation grid needs a WGS84 bbox and source.');
    }
    return pack;
  }
  function elevation(pack,p) {
    const g=pack?.elevation_grid;
    if(!g||!inBox(g.bbox,p)) {
      // Reuse measured sample positions only, never interpolate sparse DEM rays
      // into a pretend continuous terrain grid (tolerance about two metres).
      const sample=pack?.elevation_samples?.find(s=>Math.hypot((s.longitude-p[0])*Math.cos(p[1]*rad),s.latitude-p[1])*111195<=2);
      return sample?sample.elevation_m:null;
    }
    // Bilinear interpolation; north-to-south rows, west-to-east columns. No-data stays unknown.
    const x=(p[0]-g.bbox[0])/(g.bbox[2]-g.bbox[0])*(g.width-1),y=(g.bbox[3]-p[1])/(g.bbox[3]-g.bbox[1])*(g.height-1);
    const i=Math.min(g.width-2,Math.floor(x)),j=Math.min(g.height-2,Math.floor(y)),a=x-i,b=y-j;
    const vs=[g.values[j*g.width+i],g.values[j*g.width+i+1],g.values[(j+1)*g.width+i],g.values[(j+1)*g.width+i+1]];
    return vs.every(finite)?vs[0]*(1-a)*(1-b)+vs[1]*a*(1-b)+vs[2]*(1-a)*b+vs[3]*a*b:null;
  }
  function joinRings(parts) {
    const pending=parts.map(p=>p.slice()),out=[];const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
    while(pending.length) {
      const ring=pending.pop();let change=true;
      while(!same(ring[0],ring.at(-1))&&change) {
        change=false;
        for(let i=0;i<pending.length;i++) {
          let p=pending[i];if(same(ring.at(-1),p.at(-1)))p=[...p].reverse();
          if(same(ring.at(-1),p[0])){ring.push(...p.slice(1));pending.splice(i,1);change=true;break;}
        }
      }
      if(ring.length>=4&&same(ring[0],ring.at(-1)))out.push(ring);
    }
    return out;
  }
  function fromOverpass(data,bbox) {
    const features=[];
    for(const item of data.elements||[]) {
      const t=item.tags||{};
      const kind=t.natural==='coastline'?'shoreline':t.place==='island'?'island':t.natural==='water'||t.water?'water':t.natural==='wood'||t.landuse==='forest'?'woodland':/^(residential|industrial|commercial|retail)$/.test(t.landuse||'')?'built-up roughness':null;
      if(!kind)continue;
      const convert=g=>(g||[]).filter(p=>finite(p.lon)&&finite(p.lat)).map(p=>[p.lon,p.lat]);
      let geometry;
      if(item.type==='relation') {
        const members=item.members||[],outer=joinRings(members.filter(m=>m.role==='outer'||!m.role).map(m=>convert(m.geometry)).filter(p=>p.length>=2));
        const inner=joinRings(members.filter(m=>m.role==='inner').map(m=>convert(m.geometry)).filter(p=>p.length>=2));
        if(outer.length)geometry={type:'MultiPolygon',coordinates:outer.map(r=>[r,...inner.filter(h=>insideRing(h[0],r))])};
      } else {
        const c=convert(item.geometry);
        if(c.length>=2)geometry=kind==='shoreline'?{type:'LineString',coordinates:c}:c.length>=4&&c[0][0]===c.at(-1)[0]&&c[0][1]===c.at(-1)[1]?{type:'Polygon',coordinates:[c]}:null;
      }
      if(geometry)features.push({type:'Feature',properties:{kind,name:t.name||null},geometry});
    }
    return validate({type:'FeatureCollection',version:1,name:'Live OpenStreetMap geometry',bbox,source:'© OpenStreetMap contributors, ODbL — https://www.openstreetmap.org/copyright',source_date:data.osm3s?.timestamp_osm_base||new Date().toISOString(),coverage_complete:false,features});
  }
  function exposure(pack,origin,bearing,waterConfirmed=false,reachM=11112) {
    if(!pack||!finite(bearing)||!inBox(pack.bbox,[origin.longitude,origin.latitude]))return null;
    const start=[origin.longitude,origin.latitude],project=p=>xy(p,origin);
    const surface=p=>{
      if(!inBox(pack.bbox,p))return 'unknown';
      if(pack.features.some(f=>['land','island'].includes(f.properties.kind)&&contains(f.geometry,p)))return 'land';
      if(pack.features.some(f=>f.properties.kind==='water'&&contains(f.geometry,p)))return 'water';
      return pack.coverage_complete===true?'land':'unknown';
    };
    const startSurface=surface(start),obstacles=new Map(),rays=[];
    for(const offset of [-30,-15,0,15,30]) {
      const angle=(bearing+offset)*rad,dir=[Math.sin(angle),Math.cos(angle)];
      const end=[origin.longitude+dir[0]*reachM/(111195*Math.cos(origin.latitude*rad)),origin.latitude+dir[1]*reachM/111195];
      const cuts=[0,reachM],shore=[];
      for(let n=0;n<pack.features.length;n++) {
        const f=pack.features[n];let first=contains(f.geometry,start)?0:Infinity;
        for(const line of lines(f.geometry))for(let i=1;i<line.length;i++) {
          const a=project(line[i-1]),b=project(line[i]),v=[b[0]-a[0],b[1]-a[1]],cross=dir[0]*v[1]-dir[1]*v[0];
          if(Math.abs(cross)<1e-9)continue;
          const d=(a[0]*v[1]-a[1]*v[0])/cross,t=(a[0]*dir[1]-a[1]*dir[0])/cross;
          if(d>=0&&d<=reachM&&t>=0&&t<=1) {
            cuts.push(d);first=Math.min(first,d);
            if(['shoreline','land','island','water'].includes(f.properties.kind))shore.push(d);
          }
        }
        if(finite(first)&&['island','woodland','built-up roughness'].includes(f.properties.kind)) {
          const old=obstacles.get(n);if(!old||first<old.distance_nm*1852)obstacles.set(n,{kind:f.properties.kind,name:f.properties.name||null,distance_nm:first/1852,bearing_deg:(bearing+offset+360)%360,geometry_based:true});
        }
      }
      cuts.sort((a,b)=>a-b);let land=0,unknown=0,fetch=0,stillWater=startSurface==='water';
      for(let i=1;i<cuts.length;i++) {
        const mid=(cuts[i-1]+cuts[i])/2,p=[start[0]+dir[0]*mid/(111195*Math.cos(origin.latitude*rad)),start[1]+dir[1]*mid/111195],s=surface(p),length=cuts[i]-cuts[i-1];
        if(s==='land')land+=length;if(s==='unknown')unknown+=length;
        if(stillWater&&s==='water')fetch=cuts[i];else stillWater=false;
      }
      rays.push({bearing_deg:(bearing+offset+360)%360,fetch_m:startSurface==='water'?fetch:null,
        mapped_shore_m:(startSurface==='water'||waterConfirmed)&&startSurface!=='land'&&shore.length?Math.min(...shore):null,
        land_m:land,unknown_m:unknown,complete:pack.coverage_complete===true&&unknown<0.1&&inBox(pack.bbox,end),reach_m:reachM});
    }
    const exact=rays.filter(r=>r.complete&&r.fetch_m!==null),mapped=rays.map(r=>r.mapped_shore_m).filter(finite);
    return {rays,start_surface:startSurface,obstacles:[...obstacles.values()].sort((a,b)=>a.distance_nm-b.distance_nm),
      fetch_min_m:exact.length===rays.length?Math.min(...exact.map(r=>r.fetch_m)):null,
      fetch_max_m:exact.length===rays.length?Math.max(...exact.map(r=>r.fetch_m)):null,
      mapped_shore_min_m:mapped.length?Math.min(...mapped):null,complete:exact.length===rays.length,
      source:pack.source,source_date:pack.source_date,name:pack.name||'Local geography'};
  }
  function snapshot(terrain,origin) {
    const samples=[{...origin,elevation_m:terrain?.origin_elevation_m},...(terrain?.samples||[])].filter(p=>finite(p.latitude)&&finite(p.longitude)&&finite(p.elevation_m)).map(p=>({latitude:p.latitude,longitude:p.longitude,elevation_m:p.elevation_m}));
    const base=terrain?.geography;
    if(!samples.length&&!base?.features?.length&&!base?.elevation_grid&&base?.coverage_complete!==true)throw Error('No usable DEM or shoreline data was returned. '+(terrain?.warnings||[]).join(' '));
    const dx=12000/(111195*Math.cos(origin.latitude*rad)),dy=12000/111195;
    const pack={...(base||{type:'FeatureCollection',version:1,name:'DEM-only geography snapshot',bbox:[origin.longitude-dx,origin.latitude-dy,origin.longitude+dx,origin.latitude+dy],source:'No shoreline geometry available',source_date:new Date().toISOString(),coverage_complete:false,features:[]}),
      elevation_samples:samples,elevation_samples_source:terrain?.elevation_source||'Source unavailable',snapshot_warnings:[...(terrain?.warnings||[])]};
    return validate(pack);
  }
  return {validate,elevation,fromOverpass,exposure,contains,inBox,snapshot};
})();
globalThis.BrowserGeography=BrowserGeography;
if(typeof module!=='undefined')module.exports=BrowserGeography;

/* Plain-language presentation of the calculated evidence. No new wind corrections.
 * Skew-T and parcel explanations follow NOAA JetStream; cloud levels are estimates.
 */
const ForecastStory = (() => {
  const valid=v=>typeof v==='number'&&Number.isFinite(v);
  const stamp=p=>String(p.time_text||p.key||p.time||p.time_label||'').replace(' ','T').slice(0,16);
  const epoch=p=>Date.parse(stamp(p)+'Z');
  const ordered=xs=>[...xs].filter(x=>Number.isFinite(epoch(x))).sort((a,b)=>epoch(a)-epoch(b));
  const delta=(a,b)=>(b-a+540)%360-180;
  const compass=d=>['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(((d%360)+360)%360/22.5)%16];
  const range=(xs,unit='')=>{
    const values=xs.filter(valid);
    if(!values.length)return 'unavailable';
    const lo=Math.round(Math.min(...values)),hi=Math.round(Math.max(...values));
    return `${lo===hi?lo:`${lo}-${hi}`}${unit}`;
  };
  const guide=[
    {title:'Red and blue: temperature and moisture',text:'Read upward to look higher in the air column. Red is the air temperature; blue is its dew point, the temperature at which it would become saturated. When they lie close together at the same height, the air is humid and cloud is more plausible if it is lifted. A wide gap means drier air. Read temperature against the sloping grid, rather than judging the slope of the red line alone.'},
    {title:'Dashed purple: follow a small pocket of rising air',text:'Imagine lifting a small pocket of air from near the surface. It expands and cools as pressure falls. Once moisture condenses, the heat released slows that cooling. The purple line follows this simplified journey. At the same height, a pocket warmer than the surrounding red line has more help to keep rising; a cooler pocket tends to lose that lift. This helps explain thermal convection, but does not tell us a gust speed.'},
    {title:'Wind marks and background lines',text:'The black wind marks show speed and direction at different heights. Stronger wind above the surface is a supply of faster-moving air; mixing is needed to bring some of it down. Use the separate 10 m forecast for surface wind rather than reading an upper-level barb as the wind on the water. The faint background lines are guides to how air cools before and after cloud forms. LCL marks an estimated cloud base for air that is forced upward; CCL is the cloud base associated with surface heating.'},
  ];
  function pocket(state,profile) {
    if(!state.base)return null;
    const lifted=globalThis.Sounding.parcel(profile.levels);
    if(!lifted)return null;
    const origin=state.base.geopotential_height_m;
    const comparisons=profile.levels.filter(l=>valid(l.temperature_c)&&valid(l.geopotential_height_m)&&valid(origin)&&l.geopotential_height_m-origin>=200&&l.geopotential_height_m-origin<=1500).map(l=>{
      const nearest=lifted.points.reduce((a,b)=>Math.abs(b[1]-l.pressure_hpa)<Math.abs(a[1]-l.pressure_hpa)?b:a);
      return Math.abs(nearest[1]-l.pressure_hpa)<=3?nearest[0]-l.temperature_c:null;
    }).filter(valid);
    if(comparisons.length<2)return null;
    if(comparisons.some(t=>t>1))return 'The simple rising-air calculation becomes warmer than its surroundings at some sampled low levels. That favours further rising once air gets there, although a stable layer below can still stop it getting started.';
    if(comparisons.every(t=>t< -0.5))return 'The lifted pocket stays cooler than its surroundings at the sampled low levels. It would tend to stop rising unless heating or forced lifting gives it more help.';
    return 'The lifted pocket is close to the surrounding temperature at some low levels. Small changes in heating, moisture or lifting could therefore matter.';
  }
  function moistureText(state,profile) {
    const lower=profile.levels.filter(l=>l.pressure_hpa>=700&&valid(l.temperature_c)&&valid(l.relative_humidity_pct));
    const gaps=lower.map(l=>({level:l,dew:globalThis.Sounding.dewpoint(l.temperature_c,l.relative_humidity_pct)})).filter(x=>valid(x.dew)).map(x=>({...x,gap:x.level.temperature_c-x.dew}));
    if(gaps.length<2)return 'There are too few temperature and moisture points in the lower air to describe the spacing of the red and blue lines reliably.';
    const close=gaps.filter(x=>x.gap<=2);
    if(close.length) {
      const heights=close.map(x=>valid(x.level.geopotential_height_m)&&valid(state.base?.geopotential_height_m)?x.level.geopotential_height_m-state.base.geopotential_height_m:null).filter(valid);
      const where=heights.length?` near ${range(heights,' m')} above the starting level`:'';
      return `The red temperature and blue dew-point lines come close together at some lower levels${where}. That air is already humid, so further lifting or cooling could bring it into cloud. The gaps between sampled levels mean the sounding cannot locate a precise cloud layer.`;
    }
    if(gaps.filter(x=>x.gap>=8).length>=gaps.length/2)return 'The red and blue lines are well separated through much of the sampled lower air. It is relatively dry there and needs more lifting or cooling to form cloud. Thin moist layers between the samples can still be missed.';
    return 'The red and blue lines are separated in the sampled lower air, so it is not saturated there. Cloud formation would need more cooling or lifting; the sounding does not show a definite low cloud layer.';
  }
  function mixingText(state,profile) {
    if(!state.base)return 'There is too little near-surface information to judge how easily air can rise or mix.';
    const lines=[];
    if(state.inversion>=1)lines.push('A warmer layer sits above cooler air near the surface. This acts like a lid: a rising pocket can become cooler and heavier than its surroundings, slowing its rise and limiting exchange with the faster air above.');
    else if(state.mixing)lines.push('Some of the lower air looks able to mix. Rising and sinking motions can exchange air between levels, carrying slower air upward and some faster air downward.');
    else if(valid(state.inversion))lines.push('There is no strong temperature inversion in the sampled lower air, but that alone does not prove that the whole layer is mixing. The available stability and wind-shear information does not give a clear route for stronger wind to reach the water.');
    else lines.push('The lower temperature structure is too incomplete to say whether a stable lid is holding the wind above the surface.');
    const motion=pocket(state,profile);if(motion)lines.push(motion);
    return lines.join(' ');
  }
  function gustText(state,profile) {
    if(!state.aloft||!state.base)return 'There is not enough low-level wind information to judge whether there is a stronger breeze above the surface waiting to mix down.';
    const base=state.base,aloft=state.aloft, height=Math.round((aloft.geopotential_height_m-base.geopotential_height_m)/50)*50;
    const lines=[`The sounding has about ${Math.round(aloft.wind_speed_kt)} knots near ${height} m above its starting level.`];
    const surplus=valid(base.wind_speed_kt)?aloft.wind_speed_kt-base.wind_speed_kt:null;
    if(valid(surplus)&&surplus<3)lines.push('That is not much stronger than the lowest wind in the sounding, so this profile gives little extra wind to draw down from above.');
    else if(state.inversion>=1||state.d.marine_delta>1.5)lines.push('There is faster air above, but the stable lower air can hold back its transfer to the water. Stronger gusts can still occur; this profile does not justify assuming that the full wind aloft will reach the surface.');
    else if(state.mixing&&valid(surplus)&&surplus>=5) {
      lines.push('With faster air above and some lower layers able to mix, stronger gusts reaching the water are a credible concern, especially on exposed stretches. The sounding does not establish their exact strength or how often they will arrive.');
      if(valid(base.wind_direction_deg)) {
        const change=delta(base.wind_direction_deg,aloft.wind_direction_deg);
        if(Math.abs(change)>=15)lines.push(`If that air mixes down, stronger gusts could arrive more from ${compass(aloft.wind_direction_deg)} than ${compass(base.wind_direction_deg)}. That would be a ${change>0?'clockwise turn (veer)':'turn anticlockwise (back)'}; island and hill wakes can disrupt the pattern.`);
      }
    } else lines.push('Faster air is available above, but there is not enough evidence of a connected mixing layer to say that it will push through to the water.');
    if(!valid(state.d.marine_delta))lines.push('Without a water-temperature comparison, the behaviour of the very lowest air remains uncertain.');
    return lines.join(' ');
  }
  function thermalText(state,profile,waterOverride=false) {
    if(!state.base)return 'Heating and cloud-base estimates are unavailable because the parcel starting conditions are missing.';
    const d=state.d,base=state.base,lines=[];
    if(valid(d.marine_delta)) {
      const difference=Math.abs(d.marine_delta).toFixed(1);
      if(d.marine_delta>0.5)lines.push(`The air is about ${difference} C warmer than the water. The cooler water can steady the air immediately above it and hold back surface-driven thermals, even while air higher up becomes easier to mix.`);
      else if(d.marine_delta< -0.5)lines.push(`The water is about ${difference} C warmer than the air. That favours heat passing into the lowest air and can help it rise; it does not guarantee deep convection.`);
      else lines.push('Air and water temperatures are very similar. There is little temperature difference to drive strong thermals over the water, or to provide strong thermal shelter from winds above.');
      if(!waterOverride)lines.push('This uses model sea temperature, which may differ from shallow harbour water.');
    } else lines.push('Water temperature is missing, so the thermal effect of the water cannot be judged.');
    if(valid(d.tcon_c)) {
      const heating=d.tcon_c-base.temperature_c;
      if(heating>=1)lines.push(`The simple calculation needs near-surface air to reach about ${Math.round(d.tcon_c)} C, roughly ${Math.round(heating)} C warmer than this sounding, for heating alone to produce cloud-forming thermals.`);
      else lines.push(`The calculated temperature needed for cloud-forming thermals is about ${Math.round(d.tcon_c)} C, close to or below the sounding's starting temperature. Heating is therefore not the main barrier in this simple calculation, though a stable layer and mixing with surrounding air can still matter.`);
    }
    if(valid(base.wind_speed_kt)&&base.wind_speed_kt>=15)lines.push('In this breeze, wind-driven stirring across land and water may matter more than sunshine-driven thermals. Strong wind can mix air even when surface heating is weak.');
    const lifted=globalThis.Sounding.parcel(profile.levels);
    if(lifted)lines.push(`Air forced upward would reach its estimated lifted cloud base (LCL) after about ${Math.round(lifted.lcl_agl/25)*25} m of lift. Hills or convergence could supply lifting, but this is not a promise of cloud at that height.`);
    return lines.join(' ');
  }
  function explainProfile(profile,waterOverride=false) {
    const state=globalThis.ForecastReasoning.profileState(profile);
    return [moistureText(state,profile),mixingText(state,profile),gustText(state,profile),thermalText(state,profile,waterOverride || profile.water_temperature_source==='measured')];
  }
  function create(input,result,helpers) {
    const hours=ordered(input.hours||[]).filter(h=>valid(h.wind_speed_10m)&&h.wind_speed_10m>=0&&valid(h.wind_direction_10m)&&h.wind_direction_10m>=0&&h.wind_direction_10m<=360);
    const profiles=ordered((input.profiles||[]).filter(p=>p.levels?.length));
    const days=[];
    for(const evolution of result.evolution) {
      const hs=hours.filter(h=>stamp(h).startsWith(evolution.day));
      const ps=profiles.filter(p=>stamp(p).startsWith(evolution.day)&&hs.length&&epoch(p)>=epoch(hs[0])-3*3600000&&epoch(p)<=epoch(hs.at(-1)));
      const sections=[],timeline=[];
      const comparable=ps.length>=2&&epoch(ps.at(-1))-epoch(ps[0])>=2*3600000&&ps[0].model_name===ps.at(-1).model_name;
      let lead='';
      if(!ps.length)lead='The surface forecast is available, but there are no usable soundings for this part of the day. We cannot tell from a Skew-T whether stronger wind is being held above the water.';
      else if(evolution.weakening)lead='The main change is that the warmer layer holding down the lower air becomes weaker. The atmosphere is opening up to more vertical movement, so stronger winds above have a better chance of influencing the water. Whether they get all the way down still depends on the lowest air and local shelter.';
      else {
        const latest=helpers.profileState(ps.at(-1));
        if(latest.inversion>=1)lead='A stable lid remains in the lower atmosphere. There may be stronger wind above it, but the soundings suggest that some of that wind can remain separated from the water.';
        else if(latest.mixing)lead='Some of the lower atmosphere looks able to mix. If there is stronger wind above, gusts may carry part of it toward the water, although the sounding cannot tell us an exact gust speed.';
        else lead='The soundings do not show a clear, well-connected mixing layer. Treat stronger winds aloft as a possibility to watch, rather than assuming they will reach the water.';
      }
      if(comparable) {
        const a=helpers.profileState(ps[0]),b=helpers.profileState(ps.at(-1));
        const changes=[`Comparing ${ps.length} soundings from ${stamp(ps[0]).slice(11)} to ${stamp(ps.at(-1)).slice(11)} local time:`];
        if(evolution.weakening)changes.push('The low-level warm lid weakens. Rising air has less resistance, so exchange between lower and higher air becomes more plausible.');
        else if(valid(a.inversion)&&valid(b.inversion)&&b.inversion-a.inversion>=0.7)changes.push('The low-level warm lid strengthens. That makes it harder for surface air to rise through it and for the layers to exchange air.');
        else changes.push('There is no clear weakening or strengthening of a warm lid between the sampled lower levels. Thin stable layers can still be missed.');
        if(evolution.drying)changes.push(`The red and blue lines separate more high up: sampled humidity falls from about ${Math.round(a.d.upper_rh)}% to ${Math.round(b.d.upper_rh)}%. This is a real drying signal in the model, but it does not by itself mean rain will stop below.`);
        else if(valid(a.d.upper_rh)&&valid(b.d.upper_rh)&&b.d.upper_rh-a.d.upper_rh>=15)changes.push('The temperature and dew-point lines move closer together high up. That suggests increasing upper-level moisture and more scope for cloud there.');
        if(valid(a.d.ccl_agl)&&valid(b.d.ccl_agl)&&Math.abs(b.d.ccl_agl-a.d.ccl_agl)>=100)changes.push(`The cloud base associated with heating (CCL) ${b.d.ccl_agl<a.d.ccl_agl?'falls':'rises'} from about ${Math.round(a.d.ccl_agl)} to ${Math.round(b.d.ccl_agl)} m above the starting level. This describes a changing cloud-forming path; it does not, on its own, say how turbulent the air will be.`);
        if(ps[0].model_name?.includes('seamless'))changes.push('This model blends forecasts, so part of the apparent change could be a change of source rather than weather evolution.');
        sections.push({title:'What changes through the day',paragraphs:changes});
      } else if(ps.length)sections.push({title:'What changes through the day',paragraphs:['There are not enough comparable soundings separated in time to describe a reliable trend. The reading below is a snapshot, not evidence that conditions are improving or deteriorating.']});
      if(ps.length) {
        const selected=ps.filter(p=>[9,12,15,17].includes(Number(stamp(p).slice(11,13))));
        const snaps=(selected.length?selected:[ps[0],ps.at(-1)]).filter((p,i,a)=>a.findIndex(q=>stamp(q)===stamp(p))===i).slice(0,5);
        for(const p of snaps) {
          const s=helpers.profileState(p),hour=Number(stamp(p).slice(11,13));
          const state=s.inversion>=1?'A warmer layer caps the lower air.':s.mixing?'Some lower layers can exchange air.':'A clear mixing layer is not established.';
          timeline.push({time:stamp(p).slice(11),period:hour<12?'Morning':hour<15?'Midday':'Afternoon',state,
            meaning:s.inversion>=1?'Stronger wind above may be held back.':s.mixing&&s.aloft&&valid(s.base?.wind_speed_kt)&&s.aloft.wind_speed_kt>=s.base.wind_speed_kt+3?'Some faster air could be brought down in gusts.':s.mixing?'Mixing is possible, but stronger surface gusts are not established.':'The link to surface gusts remains uncertain.'});
        }
        const p=ps.at(-1),s=helpers.profileState(p);
        sections.push({title:'What the temperature and moisture lines show',paragraphs:[`At ${stamp(p).slice(11)}: ${moistureText(s,p)}`]});
        sections.push({title:'How the air can rise and mix',paragraphs:[`Reading the ${stamp(p).slice(11)} sounding: ${mixingText(s,p)}`]});
        sections.push({title:'Could stronger gusts push through to the water?',paragraphs:[`At ${stamp(p).slice(11)}: ${gustText(s,p)}`]});
        sections.push({title:'Heating, water temperature and cloud base',paragraphs:[`At ${stamp(p).slice(11)}: ${thermalText(s,p,!!input.water_override)}`]});
      }
      if(hs.length) {
        const h=hs.at(-1),exposure=helpers.terrainAt(input.terrain,h.wind_direction_10m),land=[];
        if(exposure.wake) {
          land.push(`At ${stamp(h).slice(11)}, with the wind from roughly ${compass(h.wind_direction_10m)}, there are sampled hills or mapped obstacles upwind of the sailing area.`);
          const names=exposure.obstacles.map(f=>f.name).filter(Boolean);if(names.length)land.push(`Nearby upwind features include ${[...new Set(names)].slice(0,3).join(', ')}.`);
          if(exposure.high&&exposure.max_relief>=30)land.push(`Sampled ground upwind reaches about ${Math.round(exposure.high.elevation_m)} m, around ${exposure.high.distance_nm.toFixed(1)} nautical miles away.`);
          land.push('Air crossing hills, islands or woodland can be slowed and stirred into a wake. After it returns over water it may speed up again, but the recovery depends on distance, stability and the shape of the shoreline. Expect the possibility of exposed pressure patches alongside genuinely sheltered water.');
        } else if(exposure.known)land.push(`For the roughly ${compass(h.wind_direction_10m)} wind at ${stamp(h).slice(11)}, the sampled terrain does not show a substantial upwind rise. That is not proof of clear fetch: small islands, trees and shoreline effects may still be unresolved.`);
        else land.push('The upwind land assessment is incomplete. We cannot say from these data which hills or islands are sheltering the course, or how quickly wind will recover over water.');
        if(exposure.geography) {
          const g=exposure.geography;
          if(g.start_surface==='land')land.push('The course centre falls on mapped land. Check the selected course point and the age of the shoreline data before using this exposure assessment.');
          if(g.complete)land.push(`Across five directions around the forecast wind, mapped uninterrupted water fetch ranges from ${(g.fetch_min_m/1852).toFixed(2)} to ${(g.fetch_max_m/1852).toFixed(2)} nautical miles, with a six-mile scan limit. A shorter run over water leaves less distance for air to adjust after crossing land.`);
          else if(valid(g.mapped_shore_min_m))land.push(`One of the upwind rays meets a mapped shore within ${(g.mapped_shore_min_m/1852).toFixed(2)} nautical miles. This is a provisional mapped distance: incomplete shoreline coverage could hide a closer obstacle, so it is not a verified clear-water fetch.`);
          else land.push('The shoreline data do not establish a complete upwind water fetch here. An absent intersection is not proof of open water.');
          land.push(`Local geography source: ${g.source}; dated ${g.source_date}. Wooded or built-up areas indicate possible drag and wake turbulence; their outlines do not tell us a measured wind-speed reduction.`);
        }
        const earlier=helpers.terrainAt(input.terrain,hs[0].wind_direction_10m);
        if(hs.length>1&&earlier.known&&exposure.known&&Math.abs(delta(hs[0].wind_direction_10m,h.wind_direction_10m))>=20)
          land.push(`The model wind turns from ${compass(hs[0].wind_direction_10m)} toward ${compass(h.wind_direction_10m)} during the period. That puts different land upwind, so shelter and pressure patches may move even if the overall wind speed changes little.`);
        sections.push({title:'What the land and islands could do',paragraphs:land});
      }
      const front=evolution.hypotheses.some(h=>h.startsWith('Possible approaching'));
      let frontText=front?'A front or another weather disturbance may be approaching. Falling pressure is accompanied by a change in surface wind or increasing rain. Those signals together make the idea more credible than a dry layer in the sounding alone. The data do not establish an exact arrival time or whether it is a warm or cold front.':evolution.drying?'The upper air is drying, which can happen near a changing frontal system. The surface signals here do not establish an approaching front, so we should not jump from the drying aloft to a forecast of frontal passage or rain clearing.':'There is no clear combined signal of an approaching front in this window. That does not rule one out; a short forecast window or missing pressure and rain data can hide the story.';
      if(hs.length>=2&&valid(hs[0].sea_level_pressure)&&valid(hs.at(-1).sea_level_pressure)) {
        const change=hs.at(-1).sea_level_pressure-hs[0].sea_level_pressure;
        frontText+=` The model pressure ${change<0?'falls':'rises'} by about ${Math.abs(change).toFixed(1)} hPa between ${stamp(hs[0]).slice(11)} and ${stamp(hs.at(-1)).slice(11)}.`;
      }
      sections.push({title:'Is a front approaching?',paragraphs:[frontText]});
      days.push({day:evolution.day,lead,sections,timeline});
    }
    const model=[],rows=result.rows;
    const validTimes=new Set(hours.map(stamp));
    const referenceHours=(input.reference?.hours||[]).filter(h=>validTimes.has(stamp(h)));
    if(hours.length) {
      model.push(`The model's 10 m wind is around ${range(hours.map(h=>h.wind_speed_10m),' knots')} across the requested period. ${hours.some(h=>valid(h.wind_gust_10m))?`Its gusts are around ${range(hours.map(h=>h.wind_gust_10m),' knots')}.`:'The model gust forecast is unavailable.'} These are the surface forecasts, separate from the stronger wind that may appear higher in the sounding.`);
      if(referenceHours.length&&input.reference.model===input.model)model.push(`At the comparison point${input.reference.confirmed_exposed?' confirmed as exposed':' (whose exposure has not been confirmed)'}, the same model gives about ${range(referenceHours.map(h=>h.wind_speed_10m),' knots')}. A stronger exposed forecast can support concern about gusts or wind recovery, but it can also reflect real shelter at the sailing area.`);
      const adjusted=rows.filter(r=>r.uplift>0);
      if(adjusted.length)model.push(`Putting the soundings, water temperature and exposed comparison together, the working mean-wind range is about ${Math.floor(Math.min(...rows.map(r=>r.working_low)))}-${Math.ceil(Math.max(...rows.map(r=>r.working_high)))} knots. The upper part allows for some faster air reaching exposed water; the original model remains a credible sheltered outcome. Confidence in the upward allowance is low because it has not been checked against local observations.`);
      else model.push('The combined evidence does not justify raising the mean wind above the model at present. Stronger wind aloft still deserves attention, but it is not enough on its own to override the surface forecast.');
      if(profiles.some(p=>p.model_name!==input.model))model.push('The sounding and surface forecast are not all from the same model. Differences between them may partly reflect the models, so compare them cautiously.');
    } else model.push('There is not enough valid 10 m wind data to turn the sounding discussion into a surface wind forecast.');
    const caveats=[];
    if(!profiles.length)caveats.push('Sounding data are missing, so the vertical-air discussion is incomplete.');
    if(!input.reference?.hours?.length)caveats.push('An exposed-water reference has not been supplied; the local-versus-offshore wind difference is unknown.');
    if(!input.terrain?.features_available)caveats.push('Mapped islands, trees or buildings are missing or incomplete, so local shelter remains uncertain.');
    if(!input.water_override)caveats.push('Water temperature has not been supplied from a local measurement. Shallow harbour water can differ from the sea model.');
    return {overview:days.length===1?days[0].lead:days.length?'The air column changes through the forecast period. Read each day separately: the balance between mixing, water temperature and land shelter can change.':'There is not enough information for a sounding-based weather story.',guide,days,model,caveats};
  }
  function render(story,escape) {
    const paras=xs=>xs.map(p=>`<p>${escape(p)}</p>`).join('');
    const days=story.days.map(day=>`<article class="weather-story-day"><h3>${escape(day.day)}: the weather story</h3>${story.days.length>1?`<p><strong>${escape(day.lead)}</strong></p>`:''}${day.timeline.length?`<table class="story-timeline"><thead><tr><th>Time</th><th>What the sounding shows</th><th>What this could mean on the water</th></tr></thead><tbody>${day.timeline.map(t=>`<tr><td>${escape(t.time)}<br>${escape(t.period)}</td><td>${escape(t.state)}</td><td>${escape(t.meaning)}</td></tr>`).join('')}</tbody></table>`:''}${day.sections.map(s=>`<h4>${escape(s.title)}</h4>${paras(s.paragraphs)}`).join('')}</article>`).join('');
    return `<div class="weather-story"><p class="story-overview"><strong>${escape(story.overview)}</strong></p><h3>Reading the Skew-T: what the lines mean</h3>${story.guide.map(g=>`<p><strong>${escape(g.title)}.</strong> ${escape(g.text)}</p>`).join('')}${days}<h3>Now compare that with the 10 m wind forecast</h3>${paras(story.model)}${story.caveats.length?'<h3>What could change this view?</h3>'+paras(story.caveats):''}<p class="map-caption">This is a reasoned reading of model forecasts, not a measured gust probability. <a href="https://www.noaa.gov/jetstream/upperair/skew-t-plots">NOAA Skew-T guide</a> and <a href="https://www.noaa.gov/jetstream/upperair/parcel-theory">parcel theory</a> explain the background.</p></div>`;
  }
  return {create,render,explainProfile,guide};
})();
globalThis.ForecastStory=ForecastStory;
if(typeof module!=='undefined')module.exports=ForecastStory;

/* Evidence-led sailing briefing. Heuristic scenarios, not calibrated corrections.
 * Shared by static Pages and the browser presentation of local Python reports.
 * All time comparisons use the API's local timestamp, never the browser timezone.
 */
const ForecastReasoning = (() => {
  const valid = v => typeof v === 'number' && Number.isFinite(v);
  const avg = xs => {const a=xs.filter(valid);return a.length?a.reduce((a,b)=>a+b,0)/a.length:null;};
  const turn = (a,b) => ((b-a+540)%360)-180;
  const stamp = item => String(item.time_text || item.key || item.time || item.time_label || '').replace(' ','T').slice(0,16);
  const epoch = item => {const s=stamp(item);return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)?Date.parse(s+'Z'):NaN;};
  const sort = items => [...items].filter(x=>Number.isFinite(epoch(x))).sort((a,b)=>epoch(a)-epoch(b));
  const S = () => globalThis.Sounding;
  const storyEngine = () => globalThis.ForecastStory || (typeof require === 'function' ? require('./forecast_story.js') : null);
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  function nearby(items,h,maxMinutes=90) {
    const candidates=items.filter(p=>stamp(p).slice(0,10)===stamp(h).slice(0,10));
    const p=candidates.reduce((best,p)=>!best||Math.abs(epoch(p)-epoch(h))<Math.abs(epoch(best)-epoch(h))?p:best,null);
    return p && Math.abs(epoch(p)-epoch(h))<=maxMinutes*60000?p:null;
  }
  function profileState(p) {
    const levels=[...p.levels].sort((a,b)=>b.pressure_hpa-a.pressure_hpa), d=S().diagnostics(p);
    const lifted=S().parcel(levels), base=lifted?.base;
    const origin=base?.geopotential_height_m;
    const low=levels.filter(l=>valid(l.temperature_c)&&valid(l.geopotential_height_m)&&valid(origin)&&l.geopotential_height_m>=origin&&l.geopotential_height_m-origin<=1500);
    let inversion=0;
    for(let i=1;i<low.length;i++)inversion=Math.max(inversion,low[i].temperature_c-low[i-1].temperature_c);
    const winds=levels.filter(l=>!l.is_surface&&valid(l.wind_speed_kt)&&valid(l.wind_direction_deg)&&valid(l.geopotential_height_m)&&valid(origin)&&l.geopotential_height_m-origin>=100&&l.geopotential_height_m-origin<=1500);
    const aloft=winds.reduce((best,l)=>!best||l.wind_speed_kt>best.wind_speed_kt?l:best,null);
    const ri=d.ri_layers.filter(l=>l.upper_m<=1500);
    return {d,base,aloft,inversion:low.length>=2?inversion:null,
      mixing:ri.some(l=>l.ri<0.25), min_ri:ri.length?Math.min(...ri.map(l=>l.ri)):null,
      moist_rh:avg(levels.filter(l=>l.pressure_hpa>=700&&l.pressure_hpa<=850).map(l=>l.relative_humidity_pct))};
  }
  const G=()=>globalThis.BrowserGeography || (typeof require==='function'?require('./geography.js'):null);
  function terrainAt(terrain,direction) {
    if(!terrain)return {known:false,obstacles:[],max_relief:null};
    const samples=(terrain.samples||[]).filter(s=>valid(s.elevation_m)&&Math.abs(turn(direction,s.bearing_deg))<=35);
    const origin=terrain.origin_elevation_m;
    const high=samples.reduce((a,b)=>!a||b.elevation_m>a.elevation_m?b:a,null);
    const relief=high&&valid(origin)?Math.max(0,high.elevation_m-origin):null;
    const geography=terrain.geography&&terrain.location?G()?.exposure(terrain.geography,terrain.location,direction,terrain.water_confirmed):null;
    const obstacles=geography?geography.obstacles:(terrain.features||[]).filter(f=>Math.abs(turn(direction,f.bearing_deg))<=35 && f.distance_nm<=6);
    return {known:samples.length>0,obstacles,max_relief:relief,high,geography,
      wake:(valid(relief)&&relief>=30)||obstacles.length>0};
  }
  function venueEffects(terrain,hours) {
    const notes=[],hs=sort(hours||[]).filter(h=>valid(h.wind_direction_10m));
    const samples=(terrain?.samples||[]).filter(p=>valid(p.elevation_m));
    if(samples.length)notes.push(`DEM: ${samples.length} valid terrain samples; ${terrain.elevation_source||'source not recorded'}. ${valid(terrain.origin_elevation_m)?`Course elevation is approximately ${terrain.origin_elevation_m.toFixed(0)} m.`:'Course elevation is missing, so terrain height relative to the course is uncertain.'}`);
    else notes.push('DEM heights unavailable: no terrain shelter assessment can be made from elevation data for this report.');
    const selected=[hs[0],hs[Math.floor(hs.length/2)],hs.at(-1)].filter((h,i,a)=>h&&a.indexOf(h)===i);
    for(const h of selected) {
      const e=terrainAt(terrain,h.wind_direction_10m),prefix=`${stamp(h).replace('T',' ')} local, wind from ${Math.round(h.wind_direction_10m)} degrees`;
      if(e.high) {
        const rise=valid(e.max_relief)?`, about ${e.max_relief.toFixed(0)} m above the course`:'';
        notes.push(`${prefix}: the highest sampled upwind elevation is ${e.high.elevation_m.toFixed(0)} m${rise}, ${e.high.distance_nm.toFixed(1)} nm away at ${e.high.bearing_deg.toFixed(0)} degrees. ${e.max_relief>=30?'This rise can shelter the course and generate a turbulent wake; the sampled heights do not quantify a wind-speed reduction.':'No substantial upwind rise is resolved at these sample positions; small banks and terrain between samples can still be missed.'}`);
      }
      if(e.obstacles.length)notes.push(`${prefix}: upwind mapped obstacles include ${e.obstacles.slice(0,4).map(f=>f.name?`${f.name} (${f.kind})`:f.kind).join(', ')}. Air crossing these areas can be slowed and stirred; exposure can vary across the course.`);
      const g=e.geography;
      if(g?.start_surface==='land')notes.push(`${prefix}: the course centre falls on mapped land. Check the course point and shoreline dataset; it cannot support a marine wind-recovery adjustment.`);
      if(g?.complete)notes.push(`${prefix}: mapped uninterrupted water fetch is ${(g.fetch_min_m/1852).toFixed(2)} to ${(g.fetch_max_m/1852).toFixed(2)} nm across five upwind rays (6 nm scan limit). A shorter run over water leaves less distance for wind to recover after crossing land.`);
      else if(valid(g?.mapped_shore_min_m))notes.push(`${prefix}: a mapped shoreline intersects an upwind ray within ${(g.mapped_shore_min_m/1852).toFixed(2)} nm. Coverage is incomplete, so this is not verified unobstructed water fetch.`);
    }
    if(hs.length>1&&Math.abs(turn(hs[0].wind_direction_10m,hs.at(-1).wind_direction_10m))>=20)notes.push('The wind direction changes appreciably through the forecast window, placing different land upwind. Shelter, wakes and exposed patches can move as a result.');
    if(!hs.length)notes.push('No valid hourly wind directions: the upwind terrain and obstacle sectors cannot be selected.');
    if(terrain?.geography) {
      const g=terrain.geography;
      notes.push(`Mapped geography: ${g.name||'local snapshot'}; ${g.source}; dated ${g.source_date}. ${g.coverage_complete===true?'A complete water mask is declared within its extent.':'Coverage is incomplete; a missing obstacle or shore intersection does not prove open water.'}`);
    } else notes.push('Shoreline, islands and vegetation geometry are unavailable. DEM heights can identify hills, but cannot determine water fetch or tree/building shelter.');
    notes.push(...(terrain?.warnings||[]));
    return [...new Set(notes)];
  }
  function trends(profiles,hours) {
    const days=[...new Set(hours.map(h=>stamp(h).slice(0,10)))];
    return days.map(day=>{
      const hs=sort(hours.filter(h=>stamp(h).startsWith(day)));
      const ps=sort(profiles.filter(p=>p.levels?.length&&stamp(p).startsWith(day)&&hs.length&&epoch(p)>=epoch(hs[0])-3*3600000&&epoch(p)<=epoch(hs.at(-1))));
      const evidence=[], hypotheses=[];
      let weakening=false, drying=false;
      if(ps.length>=2 && epoch(ps.at(-1))-epoch(ps[0])>=2*3600000 && ps[0].model_name===ps.at(-1).model_name) {
        const a=profileState(ps[0]),b=profileState(ps.at(-1));
        const span=`${stamp(ps[0]).slice(11)}-${stamp(ps.at(-1)).slice(11)} local`;
        if(valid(a.inversion)&&valid(b.inversion)&&a.inversion>=1&&a.inversion-b.inversion>=0.7){
          weakening=true;evidence.push(`Resolved low-level inversion weakens from ${a.inversion.toFixed(1)} to ${b.inversion.toFixed(1)} C (${span}); downward momentum transfer may become less restricted.`);
        }
        if(valid(a.d.ccl_agl)&&valid(b.d.ccl_agl)&&Math.abs(b.d.ccl_agl-a.d.ccl_agl)>=100)
          evidence.push(`CCL changes from ${a.d.ccl_agl.toFixed(0)} to ${b.d.ccl_agl.toFixed(0)} m above parcel origin (${span}); this alone does not establish deeper mixing.`);
        if(valid(a.d.upper_rh)&&valid(b.d.upper_rh)&&a.d.upper_rh-b.d.upper_rh>=15){
          drying=true;evidence.push(`Sampled 500-300 hPa RH falls from ${a.d.upper_rh.toFixed(0)}% to ${b.d.upper_rh.toFixed(0)}% (${span}): upper-level drying. A frontal dry intrusion is one possible explanation, not an identification.`);
        }
        if(ps[0].model_name?.includes('seamless'))evidence.push('Seamless soundings may change source model with lead time; apparent evolution can include a model transition.');
      } else evidence.push('Insufficient comparable soundings separated by at least two hours to establish vertical-profile evolution.');
      if(hs.length>=2 && epoch(hs.at(-1))-epoch(hs[0])>=3*3600000) {
        const a=hs[0],b=hs.at(-1),duration=(epoch(b)-epoch(a))/3600000;
        const pressures=hs.filter(h=>valid(h.sea_level_pressure)), rains=hs.filter(h=>valid(h.precipitation));
        const pressureFall=valid(a.sea_level_pressure)&&valid(b.sea_level_pressure)?a.sea_level_pressure-b.sea_level_pressure:null;
        const windTurn=valid(a.wind_direction_10m)&&valid(b.wind_direction_10m)?Math.abs(turn(a.wind_direction_10m,b.wind_direction_10m)):0;
        const rainIncrease=rains.length>=2?rains.at(-1).precipitation-rains[0].precipitation:null;
        if(valid(pressureFall))evidence.push(`Model pressure ${pressureFall>=0?'falls':'rises'} ${Math.abs(pressureFall).toFixed(1)} hPa over ${duration.toFixed(1)} hours; surface wind turns ${windTurn.toFixed(0)} degrees.`);
        if(valid(rainIncrease))evidence.push(`Model precipitation rate changes from ${rains[0].precipitation.toFixed(1)} to ${rains.at(-1).precipitation.toFixed(1)} mm/h.`);
        if(valid(pressureFall)&&pressureFall/duration*3>=1.5 && (windTurn>=25 || (valid(rainIncrease)&&rainIncrease>=0.2)))
          hypotheses.push('Possible approaching frontal disturbance: falling pressure is accompanied by a wind change and/or increasing precipitation. Timing and front type remain uncertain; verify against synoptic charts and observations.');
        else if(drying)hypotheses.push('Upper-level drying is evident, but the available surface pressure/rain/wind signals do not establish a frontal approach or the end of rain.');
        else hypotheses.push('No coherent frontal-approach signal meets the combined pressure and wind/rain criteria. This does not rule out a front.');
        if(pressures.length<hs.length||rains.length<hs.length)evidence.push('Some pressure or precipitation fields are missing; frontal reasoning is incomplete.');
      } else hypotheses.push('The forecast window is too short for the three-hour surface tendency assessment.');
      return {day,evidence,hypotheses,weakening,drying};
    });
  }
  function analyze(input) {
    const hours=sort(input.hours||[]).filter(h=>valid(h.wind_speed_10m)&&h.wind_speed_10m>=0&&valid(h.wind_direction_10m)&&h.wind_direction_10m>=0&&h.wind_direction_10m<=360);
    const profiles=sort((input.profiles||[]).filter(p=>p.levels?.length));
    const reference=input.reference, terrain=input.terrain;
    const evolution=trends(profiles,hours), rows=[];
    const limitations=[...(input.warnings||[])];
    if(!reference?.hours?.length)limitations.push('No exposed reference forecast: an offshore-to-harbour wind deficit cannot be assessed.');
    if(reference?.hours?.length&&!reference.confirmed_exposed)limitations.push('Reference exposure is unconfirmed; its wind comparison cannot trigger a numerical adjustment.');
    if(!terrain?.samples?.some(s=>valid(s.elevation_m)))limitations.push('Terrain heights unavailable; local topographic exposure is unresolved.');
    if(!terrain?.features_available)limitations.push('Island, woodland and building footprints unavailable; a DEM alone cannot establish shelter or over-water fetch.');
    for(const h of hours) {
      const p=nearby(profiles,h), state=p?profileState(p):null;
      const ref=reference?.model===input.model?nearby(reference.hours||[],h,0):null;
      const exposure=terrainAt(terrain,h.wind_direction_10m);
      const evidence=[], blockers=[];
      const matches=(input.model_runs||[]).map(run=>nearby(run.hours||[],h,0)).filter(Boolean);
      const speeds=matches.map(x=>x.wind_speed_10m).filter(valid);
      const spread=speeds.length>=2?Math.max(...speeds)-Math.min(...speeds):null;
      const uncertainty=Math.min(5,Math.max(1.5,valid(spread)?spread/2:1.5));
      let uplift=0;
      if(state) {
        if(state.aloft)evidence.push(`${state.aloft.wind_speed_kt.toFixed(0)} kt at about ${(state.aloft.geopotential_height_m-state.base.geopotential_height_m).toFixed(0)} m above parcel origin (${p.model_name}, ${stamp(p).slice(11)} local).`);
        if(valid(state.min_ri))evidence.push(`Lowest resolved layer Ri below 1.5 km: ${state.min_ri.toFixed(2)}; ${state.mixing?'some layers permit buoyant/shear instability':'resolved stratification restricts the mixing case'}.`);
        if(valid(state.d.marine_delta))evidence.push(`Air minus water ${state.d.marine_delta.toFixed(1)} C (${input.water_override?'user-supplied water temperature':'model sea temperature'}).`);
        if(p.model_name!==input.model)blockers.push('The sounding is from a different model; it supports qualitative reasoning, not a numerical uplift.');
        if(state.inversion>=1)blockers.push('A resolved low-level inversion still restricts mixing.');
        if(state.d.marine_delta>1.5)blockers.push('Air is appreciably warmer than the water; marine stabilisation weakens the recovery hypothesis.');
      } else blockers.push('No sounding within 90 minutes of this forecast hour.');
      if(exposure.high)evidence.push(`Upwind DEM peak ${exposure.high.elevation_m.toFixed(0)} m at ${exposure.high.bearing_deg.toFixed(0)} degrees / ${exposure.high.distance_nm.toFixed(1)} nm; direction cone +/-35 degrees.`);
      if(exposure.obstacles.length)evidence.push(`Upwind mapped features: ${exposure.obstacles.slice(0,3).map(f=>f.name||f.kind).join(', ')}. ${exposure.geography?'Full footprints intersect the upwind rays.':'Centroid bearings approximate their exposure.'}`);
      if(exposure.geography) {
        const g=exposure.geography;
        if(g.complete)evidence.push(`Mapped uninterrupted water fetch across five upwind rays: ${(g.fetch_min_m/1852).toFixed(2)} to ${(g.fetch_max_m/1852).toFixed(2)} nm (scan limit 6 nm).`);
        else if(valid(g.mapped_shore_min_m))evidence.push(`Nearest mapped upwind shoreline intersection: ${(g.mapped_shore_min_m/1852).toFixed(2)} nm; incomplete coverage means this is not verified clear-water fetch.`);
        if(g.start_surface==='land')blockers.push('The course centre is mapped on land. Check the course coordinates or shoreline data; no recovery uplift is made.');
        evidence.push(`Geography: ${g.name}; ${g.source}; snapshot ${g.source_date}.`);
      }
      if(exposure.wake)evidence.push('Upwind terrain/roughness supports a real wake as well as gust and shift variability; it does not prove the model wind deficit is excessive.');
      if(ref) {
        evidence.push(`Same-model reference ${ref.wind_speed_10m.toFixed(1)} kt versus local ${h.wind_speed_10m.toFixed(1)} kt at the same valid time.`);
        const gap=ref.wind_speed_10m-h.wind_speed_10m;
        const aligned=Math.abs(turn(h.wind_direction_10m,ref.wind_direction_10m))<=30;
        const momentum=state?.aloft && state.aloft.wind_speed_kt>=h.wind_speed_10m+5;
        const mixing=state?.mixing && valid(state.inversion)&&state.inversion<1 && valid(state.d.marine_delta)&&state.d.marine_delta<=1.5;
        const geometry=valid(reference.distance_km)&&reference.distance_km>=1&&reference.distance_km<=50&&reference.same_grid_cell===false;
        if(!exposure.known)blockers.push('Upwind terrain coverage is missing; no numerical recovery adjustment is made.');
        if(!aligned)blockers.push('Local and reference directions differ by more than 30 degrees.');
        if(!geometry)blockers.push('Reference is too close/far away or resolves to the same model grid cell.');
        if(valid(spread)&&spread>6)blockers.push('Model disagreement exceeds 6 kt; an upward adjustment is not sufficiently constrained.');
        if(reference.confirmed_exposed&&geometry&&aligned&&gap>=3&&momentum&&mixing&&exposure.known&&exposure.geography?.start_surface!=='land'&&p.model_name===input.model&&!(valid(spread)&&spread>6)) {
          // Scenario, not trained correction: recover 25-50% of the model deficit,
          // reduced when a mapped wake supports genuine shelter. Hard cap 4 kt.
          const recovery=exposure.wake||!terrain?.features_available||(exposure.geography&&!exposure.geography.complete)?0.25:0.5;
          uplift=Math.min(4,gap*recovery,(state.aloft.wind_speed_kt-h.wind_speed_10m)*0.25);
          evidence.push(`Exposed-water recovery scenario: ${(recovery*100).toFixed(0)}% of the reference deficit, capped at 4 kt and 25% of the aloft wind surplus. These coefficients are uncalibrated.`);
        } else if(gap>=3)blockers.push('The reference deficit alone does not justify a higher harbour wind; the full mixing/exposure criteria are not met.');
      } else if(reference?.hours?.length)blockers.push('No same-model reference at this exact valid time.');
      const baseline=h.wind_speed_10m;
      const low=Math.max(0,baseline-uncertainty), high=baseline+uncertainty+uplift;
      const gusts=[h.wind_gust_10m];
      if(uplift>0&&ref)gusts.push(ref.wind_gust_10m);
      let gustHigh=gusts.filter(valid).length?Math.max(baseline,...gusts.filter(valid)):null;
      // Mean upper range must not exceed the available model gust envelope.
      const workingHigh=valid(gustHigh)?Math.max(baseline,Math.min(high,gustHigh)):high;
      const directionGap=state?.aloft?turn(h.wind_direction_10m,state.aloft.wind_direction_deg):null;
      if(state?.mixing&&valid(directionGap)&&Math.abs(directionGap)>=15)evidence.push(`If momentum mixes down, stronger gusts could ${directionGap>0?'veer':'back'} toward the low-level wind aloft (${Math.abs(directionGap).toFixed(0)} degrees separation). This is a directional hypothesis, not a measured gust-shift correlation.`);
      rows.push({time:stamp(h),model_mean:baseline,working_low:Math.min(low,workingHigh),working_high:workingHigh,
        model_gust:valid(h.wind_gust_10m)?h.wind_gust_10m:null,planning_gust_high:gustHigh,
        uplift,confidence:uplift>0?'Low: uncalibrated exposed-water scenario':valid(spread)&&spread>6?'Low: model disagreement':'Model baseline retained',
        evidence,blockers,terrain_wake:!!exposure.wake});
    }
    const adjusted=rows.filter(r=>r.uplift>0);
    let summary=rows.length?`Evidence-led working mean range ${Math.floor(Math.min(...rows.map(r=>r.working_low)))}-${Math.ceil(Math.max(...rows.map(r=>r.working_high)))} kt across the requested window. ${adjusted.length?`${adjusted.length} of ${rows.length} hours support a conditional upper-wind scenario; adjustment confidence is low and the model baseline remains credible.`:'No numerical uplift is supported by the combined evidence; retain the model baseline and its uncertainty range.'}`:'Insufficient valid wind data for an interpreted briefing.';
    const fronts=evolution.filter(d=>d.hypotheses.some(h=>h.startsWith('Possible approaching')));
    if(fronts.length)summary+=' '+fronts.map(d=>`${d.day}: possible approaching frontal disturbance; pressure and wind/rain signals agree, but timing is uncertain.`).join(' ');
    if(evolution.some(d=>d.weakening))summary+=' The resolved low-level stable layer weakens during part of the window; increased momentum transfer is possible where marine stability permits it.';
    const tactics=[];
    if(rows.some(r=>r.terrain_wake))tactics.push('Allow for spatially variable pressure and direction downstream of upwind terrain, islands or roughness. A stronger exposed-water scenario does not eliminate genuine sheltered areas.');
    if(adjusted.length)tactics.push('For exposed sections of the course, consider the upper part of the working range; retain the baseline as a credible sheltered outcome and check observations before adopting the adjustment.');
    if(rows.some(r=>r.evidence.some(e=>e.includes('stronger gusts could'))))tactics.push('Gust-associated veering/backing is a hypothesis based on the vertical wind vector. Island and hill wakes can disrupt that relationship.');
    const narrative=storyEngine()?.create(input,{rows,evolution,summary},{profileState,terrainAt});
    return {summary,rows,evolution,limitations,tactics,narrative,reference:reference?{label:reference.label,latitude:reference.latitude,longitude:reference.longitude,model:reference.model,confirmed_exposed:!!reference.confirmed_exposed}:null,
      method:'Deterministic evidence rules v1. Working ranges are heuristic planning scenarios, not calibrated prediction intervals or probabilities. Layer Ri is a coarse estimate, not a turbulence measurement. Terrain wakes and wind recovery can coexist.'};
  }
  function destination(lat,lon,bearing,nm) {
    const r=Math.PI/180, d=nm*1.852/6371, a=lat*r,b=lon*r,t=bearing*r;
    const x=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(t));
    return {latitude:x/r,longitude:((b+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(x)))/r+540)%360-180};
  }
  function terrainPoints(lat,lon) {
    const points=[{latitude:lat,longitude:lon,bearing_deg:0,distance_nm:0}];
    for(let bearing=0;bearing<360;bearing+=22.5)for(const distance of [0.5,1,2,4,6])points.push({...destination(lat,lon,bearing,distance),bearing_deg:bearing,distance_nm:distance});
    return points;
  }
  function geometry(lat,lon,a,b) {
    const r=Math.PI/180, y=Math.sin((b-lon)*r)*Math.cos(a*r),x=Math.cos(lat*r)*Math.sin(a*r)-Math.sin(lat*r)*Math.cos(a*r)*Math.cos((b-lon)*r);
    const h=Math.sin((a-lat)*r/2)**2+Math.cos(lat*r)*Math.cos(a*r)*Math.sin((b-lon)*r/2)**2;
    return {bearing_deg:(Math.atan2(y,x)/r+360)%360,distance_nm:6371*2*Math.asin(Math.sqrt(Math.min(1,h)))/1.852};
  }
  function render(result,escape) {
    const list=xs=>'<ul>'+xs.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ul>';
    const fmt=v=>valid(v)?v.toFixed(1):'Unavailable';
    const hourly=result.rows.map(r=>`<tr><td>${escape(r.time.replace('T',' '))}</td><td>${fmt(r.model_mean)}</td><td>${fmt(r.working_low)}-${fmt(r.working_high)}</td><td>${fmt(r.model_gust)}</td><td>${fmt(r.planning_gust_high)}</td><td>${escape(r.confidence)}</td></tr>`).join('');
    const trends=result.evolution.map(day=>`<h3>${escape(day.day)}: evolution and synoptic interpretation</h3>${list(day.evidence)}${list(day.hypotheses)}`).join('');
    const details=result.rows.map(r=>`<details><summary>${escape(r.time.replace('T',' '))} — evidence and constraints</summary>${list(r.evidence)}${r.blockers.length?'<strong>Constraints</strong>'+list(r.blockers):''}</details>`).join('');
    return `<section class="panel reasoning-section"><h2>Interpreted sailing forecast</h2>${result.narrative?storyEngine().render(result.narrative,escape):""}<details class="technical-forecast"><summary>Forecast numbers and calculation details</summary><p><strong>${escape(result.summary)}</strong></p><p class="map-caption">${escape(result.method)}</p>${result.reference?`<p>Reference: ${escape(result.reference.label||'Exposed reference')} at ${result.reference.latitude.toFixed(4)}, ${result.reference.longitude.toFixed(4)} (${escape(result.reference.model)}); exposure ${result.reference.confirmed_exposed?'confirmed by user':'unconfirmed'}.</p>`:''}<table><thead><tr><th>Local time</th><th>Model mean kt</th><th>Working mean range kt</th><th>Local model gust kt</th><th>Planning gust bound kt</th><th>Interpretation confidence</th></tr></thead><tbody>${hourly}</tbody></table><p class="map-caption">The gust bound uses local model gusts and, only for a supported exposed-water scenario, reference model gusts. It is not a guaranteed peak. Original model values are retained above.</p>${trends}${result.tactics?.length?'<h3>Sailing implications</h3>'+list(result.tactics):''}<h3>Hourly reasoning</h3>${details}<h3>Data limitations</h3>${list(result.limitations)}<p class="map-caption">Terrain: local elevation grid when supplied, otherwise Copernicus DEM GLO-90 via Open-Meteo. Full shoreline and obstacle geometry: imported venue pack or ? OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright). Land-cover classes indicate possible roughness, not measured roughness length. Neither source resolves a turbulent wake simulation.</p></details></section>`;
  }
  return {analyze,render,profileState,terrainAt,venueEffects,terrainPoints,destination,geometry,nearby,stamp};
})();
globalThis.ForecastReasoning = ForecastReasoning;
if(typeof module!=='undefined')module.exports=ForecastReasoning;
})();
// END GENERATED SOUNDING ENGINE

const WEATHER_HOURLY = [
  "precipitation",
  "temperature_2m",
  "pressure_msl",
  "cloud_cover",
  "cloud_cover_low",
  "wind_speed_10m",
  "wind_direction_10m",
  "wind_gusts_10m",
  "shortwave_radiation",
  "cape",
  "boundary_layer_height",
  "wind_speed_925hPa",
  "wind_direction_925hPa",
];

const MARINE_HOURLY = [
  "wave_height",
  "wave_direction",
  "wave_period",
  "sea_surface_temperature",
  "ocean_current_velocity",
  "ocean_current_direction",
];

const AUTO_PRIMARY_MODEL = "auto_highest_resolution";
const AREA_MAP_HOURS = [11, 13, 15, 17];
const BOUNDARY_LAYER_MODEL = "gfs_seamless";
const PROFILE_MODEL = "ecmwf_ifs025";
const PROFILE_PRESSURE_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100];
const BASE_AREA_GRID_RADIUS_NM = 2.0;
const DEFAULT_AREA_GRID_SIZE = 15;
const MAX_AREA_GRID_SIZE = 41;

// Keep this catalogue in sync with sailing_forecast/model_catalog.py.
// Reviewed against Open-Meteo documentation on 2026-11-27.
const HIGHEST_RESOLUTION_MODEL_ORDER = [
  "meteoswiss_icon_ch1",
  "chmi_aladin_cz_1km",
  "meteoswiss_icon_ch2",
  "metno_nordic",
  "icon_d2",
  "dwd_icon_d2_ruc_native",
  "dwd_icon_d2_native",
  "chmi_aladin_central_europe_2km",
  "geosphere_claef_austria",
  "knmi_harmonie_arome_netherlands",
  "knmi_harmonie_arome_europe",
  "dmi_harmonie_arome_europe",
  "italia_meteo_arpae_icon_2i",
  "meteofrance_arome_france_hd",
  "meteofrance_arome_france",
  "ukmo_uk_deterministic_2km",
  "gem_hrdps_continental",
  "gem_hrdps_west",
  "ncep_rrfs_conus",
  "ncep_rrfs_north_america",
  "gfs_hrrr",
  "ncep_nbm_conus",
  "jma_msm",
  "meteofrance_arpege_europe",
  "icon_eu",
  "dwd_icon_eu_native",
  "ukmo_global_deterministic_10km",
  "ecmwf_ifs",
  "gem_regional",
  "meteofrance_arpege_world",
  "cma_grapes_global",
  "gem_global",
  "ecmwf_ifs025",
  "ecmwf_aifs025_single",
  "gfs_global",
  "ncep_aigfs025",
  "ncep_hgefs025_ensemble_mean",
  "icon_global",
  "dwd_icon_global_native",
  "dwd_aicon_global_native",
  "jma_gsm",
  "gfs_seamless",
];

const OPEN_METEO_MODELS = [
  ["Open-Meteo", AUTO_PRIMARY_MODEL, "Highest resolution available", "Automatic"],
  ["Open-Meteo", "best_match", "Best match", "Automatic"],
  ["ECMWF", "ecmwf_ifs", "ECMWF IFS HRES 9 km", "Global"],
  ["ECMWF", "ecmwf_ifs025", "ECMWF IFS 0.25 deg", "Global"],
  ["ECMWF", "ecmwf_aifs025_single", "ECMWF AIFS 0.25 deg single", "Global"],
  ["CMA", "cma_grapes_global", "CMA GRAPES global", "Global"],
  ["NCEP", "gfs_seamless", "NCEP GFS seamless", "Global"],
  ["NCEP", "gfs_global", "NCEP GFS global 0.11/0.25 deg", "Global"],
  ["NCEP", "ncep_rrfs_north_america", "NCEP RRFS North America", "North America"],
  ["NCEP", "ncep_rrfs_conus", "NCEP RRFS U.S. CONUS", "United States"],
  ["NCEP", "gfs_hrrr", "NCEP HRRR U.S. CONUS (retiring; use RRFS)", "United States"],
  ["NCEP", "ncep_nbm_conus", "NCEP NBM U.S. CONUS", "United States"],
  ["NCEP", "ncep_aigfs025", "NCEP AIGFS 0.25 deg", "Global"],
  ["NCEP", "ncep_hgefs025_ensemble_mean", "NCEP HGEFS 0.25 deg ensemble mean", "Global"],
  ["JMA", "jma_seamless", "JMA seamless", "Automatic / Japan-global"],
  ["JMA", "jma_msm", "JMA MSM", "Japan region"],
  ["JMA", "jma_gsm", "JMA GSM", "Global"],
  ["DWD", "icon_seamless", "DWD ICON seamless", "Automatic / Europe-global"],
  ["DWD", "icon_global", "DWD ICON global", "Global"],
  ["DWD", "icon_eu", "DWD ICON EU", "Europe"],
  ["DWD", "icon_d2", "DWD ICON D2", "Central Europe"],
  ["DWD", "dwd_icon_global_native", "DWD ICON global native", "Global"],
  ["DWD", "dwd_aicon_global_native", "DWD AICON global native", "Global"],
  ["DWD", "dwd_icon_eu_native", "DWD ICON EU native", "Europe"],
  ["DWD", "dwd_icon_d2_native", "DWD ICON D2 native", "Central Europe"],
  ["DWD", "dwd_icon_d2_ruc_native", "DWD ICON D2 RUC native", "Central Europe"],
  ["GEM", "gem_seamless", "GEM seamless", "Automatic / Canada-global"],
  ["GEM", "gem_global", "GEM global", "Global"],
  ["GEM", "gem_regional", "GEM regional", "North America"],
  ["GEM", "gem_hrdps_continental", "GEM HRDPS continental", "Canada region"],
  ["GEM", "gem_hrdps_west", "GEM HRDPS west", "Western Canada"],
  ["Meteo-France", "meteofrance_seamless", "Meteo-France seamless", "Automatic / Europe"],
  ["Meteo-France", "meteofrance_arpege_world", "Meteo-France ARPEGE world", "Global"],
  ["Meteo-France", "meteofrance_arpege_europe", "Meteo-France ARPEGE Europe", "Europe"],
  ["Meteo-France", "meteofrance_arome_france", "Meteo-France AROME France", "France region"],
  ["Meteo-France", "meteofrance_arome_france_hd", "Meteo-France AROME France HD", "France region"],
  ["ItaliaMeteo", "italia_meteo_arpae_icon_2i", "ItaliaMeteo ARPAE ICON 2I", "Italy region"],
  ["MET Norway", "metno_seamless", "MET Norway Nordic seamless (with ECMWF)", "Nordic region"],
  ["MET Norway", "metno_nordic", "MET Norway Nordic", "Nordic region"],
  ["KNMI", "knmi_seamless", "KNMI seamless (with ECMWF)", "Netherlands / Europe"],
  ["KNMI", "knmi_harmonie_arome_europe", "KNMI Harmonie AROME Europe", "Europe"],
  ["KNMI", "knmi_harmonie_arome_netherlands", "KNMI Harmonie AROME Netherlands", "Netherlands"],
  ["DMI", "dmi_seamless", "DMI seamless (with ECMWF)", "Denmark / Europe"],
  ["DMI", "dmi_harmonie_arome_europe", "DMI Harmonie AROME Europe", "Europe"],
  ["UK Met Office", "ukmo_seamless", "UK Met Office seamless", "Automatic / UK-global"],
  ["UK Met Office", "ukmo_global_deterministic_10km", "UK Met Office global 10 km", "Global"],
  ["UK Met Office", "ukmo_uk_deterministic_2km", "UK Met Office UK 2 km", "UK region"],
  ["MeteoSwiss", "meteoswiss_icon_seamless", "MeteoSwiss ICON seamless", "Switzerland region"],
  ["MeteoSwiss", "meteoswiss_icon_ch1", "MeteoSwiss ICON CH1", "Switzerland region"],
  ["MeteoSwiss", "meteoswiss_icon_ch2", "MeteoSwiss ICON CH2", "Switzerland region"],
  ["GeoSphere", "geosphere_seamless", "GeoSphere seamless (with ECMWF)", "Austria region"],
  ["GeoSphere", "geosphere_claef_austria", "GeoSphere C-LAEF Austria", "Austria region"],
  ["CHMI", "chmi_aladin_seamless", "CHMI Aladin seamless", "Central Europe"],
  ["CHMI", "chmi_aladin_central_europe_2km", "CHMI Aladin Central Europe 2 km", "Central Europe"],
  ["CHMI", "chmi_aladin_cz_1km", "CHMI Aladin CZ 1 km", "Czech Republic"],
].map(([provider, model_id, label, region]) => ({ provider, model_id, label, region, selectable: true }));

const DEFAULT_COMPARE_MODELS = ["gfs_seamless", "ecmwf_ifs025", "meteofrance_seamless", "ukmo_seamless"];

const state = {
  selectedVenue: null,
  selectedRaceArea: null,
  venueMarker: null,
  areaLayers: [],
  windLayer: null,
  windMaps: [],
  reportHtml: "",
  models: OPEN_METEO_MODELS,
  defaultCompareModels: DEFAULT_COMPARE_MODELS,
};

const map = L.map("map", { zoomControl: true }).setView([20, 0], 2);
const osmLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: "&copy; OpenStreetMap contributors",
}).addTo(map);
const openSeaMapLayer = L.tileLayer("https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: "Map data &copy; OpenSeaMap contributors",
}).addTo(map);

const venueName = document.querySelector("#venue-name");
const venueLatitude = document.querySelector("#venue-latitude");
const venueLongitude = document.querySelector("#venue-longitude");
const raceAreaName = document.querySelector("#race-area-name");
const raceRadius = document.querySelector("#race-radius");
const courseLatitude = document.querySelector("#course-latitude");
const courseLongitude = document.querySelector("#course-longitude");
const geographyStatus = document.querySelector("#geography-status");
const referenceLatitude = document.querySelector("input[name='reference_latitude']");
const referenceLongitude = document.querySelector("input[name='reference_longitude']");
referenceLatitude.addEventListener('change',updateReferenceFromInputs);
referenceLongitude.addEventListener('change',updateReferenceFromInputs);
courseLatitude.addEventListener('change', updateVenueFromInputs);
courseLongitude.addEventListener('change', updateVenueFromInputs);
document.querySelector('#geography-file').addEventListener('change', async event => {
  const file=event.target.files[0];if(!file)return;
  try {
    if(file.size>20*1024*1024)throw Error('Clip the geography file below 20 MB.');
    const pack=BrowserGeography.validate(JSON.parse(await file.text()));
    globalThis.activeGeographyPack=pack;reasoningTerrainCache.clear();renderGeographyPack(pack);
    geographyStatus.textContent=`Loaded ${pack.name||file.name}: ${pack.features.length} geometries; ${pack.source_date}.`;
    try {localStorage.setItem('sailing-geography-v1',JSON.stringify(pack));}catch(_){geographyStatus.textContent+=' Loaded for this session; browser storage is full.';}
  } catch(error) {geographyStatus.textContent=`Geography not loaded: ${error.message}`;}
});
document.querySelector('#geography-clear').addEventListener('click',()=>{
  globalThis.activeGeographyPack=null;globalThis.lastGeographyPack=null;reasoningTerrainCache.clear();
  try{localStorage.removeItem('sailing-geography-v1');}catch(_){}
  if(state.geographyLayer){state.geographyLayer.remove();state.geographyLayer=null;}
  document.querySelector('#geography-file').value='';
  geographyStatus.textContent='Imported geography cleared; using automatic terrain and OSM geometry.';
});
let geographyDownloadUrl=null;
document.querySelector('#geography-export').addEventListener('click',downloadGeographySnapshot);
async function downloadGeographySnapshot() {
  const button=document.querySelector('#geography-export'),link=document.querySelector('#geography-download-link');
  const notify=text=>{geographyStatus.textContent=text;statusEl.textContent=text;};
  button.disabled=true;link.hidden=true;
  try {
    const courseLat=courseLatitude.value.trim(),courseLon=courseLongitude.value.trim();
    if(Boolean(courseLat)!==Boolean(courseLon))throw Error('Enter both course coordinates, or leave both blank.');
    const lat=courseLat||venueLatitude.value.trim(),lon=courseLon||venueLongitude.value.trim();
    if(!lat||!lon||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(Number(lat))>85||Math.abs(Number(lon))>180)throw Error('Select a valid course or venue on the map first.');
    const location={latitude:Number(lat),longitude:Number(lon)};
    let terrain=globalThis.lastTerrainResult;
    if(!terrain?.location||Math.abs(terrain.location.latitude-location.latitude)>1e-5||Math.abs(terrain.location.longitude-location.longitude)>1e-5) {
      notify('Fetching terrain and shoreline for the snapshot...');
      terrain=await fetchReasoningTerrain(location,document.querySelector('#course-water').checked);
    }
    const pack=globalThis.BrowserGeography.snapshot(terrain,location);
    if(geographyDownloadUrl)URL.revokeObjectURL(geographyDownloadUrl);
    geographyDownloadUrl=URL.createObjectURL(new Blob([JSON.stringify(pack)],{type:'application/json'}));
    link.href=geographyDownloadUrl;link.hidden=false;
    const samples=pack.elevation_samples.length,shapes=pack.features.length;
    notify(`Snapshot ready: ${samples} DEM samples and ${shapes} mapped shapes. ${shapes?'':'Shoreline data unavailable; DEM-only snapshot. '}If the download did not start, use the Save geography snapshot link.`);
    // Keep an attached, visible link and the object URL alive for browsers that
    // require another user gesture after an asynchronous fetch.
    link.click();
  } catch(error) {notify(`Snapshot not downloaded: ${error.message}`);}
  finally {button.disabled=false;}
}

function renderGeographyPack(pack) {
  if(state.geographyLayer)state.geographyLayer.remove();
  state.geographyLayer=L.geoJSON(pack,{style:f=>({color:f.properties.kind==='water'?'#287eaf':f.properties.kind==='woodland'?'#468b42':'#956c37',weight:1,fillOpacity:0.12})}).addTo(map);
}

const modelSelect = document.querySelector("#model-select");
const compareModels = document.querySelector("#compare-models");
const modelNote = document.querySelector("#model-note");
const statusEl = document.querySelector("#status");
const reportFrame = document.querySelector("#report-frame");
const printButton = document.querySelector("#print-report");
const windMapTime = document.querySelector("#wind-map-time");
const mapModeSelect = document.querySelector("select[name='area_map_mode']");

document.querySelector("#forecast-form").addEventListener("submit", generateForecast);
venueLatitude.addEventListener("change", updateVenueFromInputs);
venueLongitude.addEventListener("change", updateVenueFromInputs);
venueName.addEventListener("change", updateVenueFromInputs);
raceAreaName.addEventListener("change", updateVenueFromInputs);
raceRadius.addEventListener("change", updateVenueFromInputs);
windMapTime.addEventListener("change", renderWindMapOverlay);
mapModeSelect.addEventListener("change", renderWindMapOverlay);
map.on("click", event => {
  if(document.querySelector('#map-click-target').value==='reference') {
    setReferencePoint(event.latlng.lat,event.latlng.lng);
  } else if(document.querySelector('#map-click-target').value==='course') {
    courseLatitude.value=event.latlng.lat.toFixed(4);courseLongitude.value=event.latlng.lng.toFixed(4);updateVenueFromInputs();
  } else setVenuePoint(event.latlng.lat,event.latlng.lng);
});
printButton.addEventListener("click", async () => {
  if (reportFrame.contentWindow) {
    statusEl.textContent = "Preparing report images for print...";
    await waitForReportImages();
    reportFrame.contentWindow.focus();
    reportFrame.contentWindow.print();
    statusEl.textContent = "Print dialog opened.";
  }
});

init();

function init() {
  setDefaultDate();
  try {
    const pack=localStorage.getItem('sailing-geography-v1');
    if(pack){globalThis.activeGeographyPack=BrowserGeography.validate(JSON.parse(pack));renderGeographyPack(globalThis.activeGeographyPack);geographyStatus.textContent='Restored local geography: '+(globalThis.activeGeographyPack.name||'venue pack');}
    const course=JSON.parse(localStorage.getItem('sailing-course-v1')||'null');
    if(course){courseLatitude.value=course.latitude;courseLongitude.value=course.longitude;}
  }catch(_){geographyStatus.textContent='Saved geography unavailable; import it again or use the automatic scan.';}
  renderModelControls();
  statusEl.textContent = "Click the map or enter coordinates to set a custom venue.";
}

function setDefaultDate() {
  document.querySelector("input[name='date']").value = new Date().toISOString().slice(0, 10);
}

function renderModelControls() {
  modelSelect.innerHTML = groupedModels(state.models)
    .map(([provider, models]) => (
      `<optgroup label="${escapeHtml(provider)}">` +
      models.map((model) => `<option value="${model.model_id}">${escapeHtml(model.label)} - ${escapeHtml(model.region)}</option>`).join("") +
      `</optgroup>`
    ))
    .join("");
  modelSelect.value = AUTO_PRIMARY_MODEL;
  compareModels.innerHTML = state.models
    .map((model) => (
      `<label title="${escapeHtml(model.region)}"><input type="checkbox" value="${model.model_id}" ${state.defaultCompareModels.includes(model.model_id) ? "checked" : ""}>${escapeHtml(model.provider)} - ${escapeHtml(model.label)}</label>`
    ))
    .join("");
  modelNote.textContent = `${state.models.length} Open-Meteo models available. AI forecast uses the preferred primary model, with boundary layer from GFS and a selectable ECMWF or UKMO sounding.`;
}

function groupedModels(models) {
  const groups = [];
  models.forEach((model) => {
    const provider = model.provider || "Open-Meteo";
    let group = groups.find(([name]) => name === provider);
    if (!group) {
      group = [provider, []];
      groups.push(group);
    }
    group[1].push(model);
  });
  return groups;
}

function setVenuePoint(latitude, longitude, name = venueName.value || "Custom venue") {
  venueName.value = name;
  venueLatitude.value = Number(latitude).toFixed(4);
  venueLongitude.value = Number(longitude).toFixed(4);
  updateVenueFromInputs();
  map.setView([latitude, longitude], Math.max(map.getZoom(), 10));
}

function updateVenueFromInputs() {
  const latitude = Number(venueLatitude.value);
  const longitude = Number(venueLongitude.value);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    statusEl.textContent = "Click the map or enter valid latitude and longitude.";
    return;
  }
  const radiusNm = Number(raceRadius.value || 2);
  const key = slugify(venueName.value) || `custom_${latitude.toFixed(4)}_${longitude.toFixed(4)}`;
  state.selectedVenue = { key, name: venueName.value || "Custom venue", latitude, longitude, timezone: "auto" };
  const courseLat=courseLatitude.value.trim(),courseLon=courseLongitude.value.trim();
  if(Boolean(courseLat)!==Boolean(courseLon)||courseLat&&(!Number.isFinite(Number(courseLat))||Math.abs(Number(courseLat))>85||!Number.isFinite(Number(courseLon))||Math.abs(Number(courseLon))>180)) {
    state.selectedRaceArea=null;statusEl.textContent='Enter both valid course coordinates, or leave both blank.';return;
  }
  state.selectedRaceArea = { name: raceAreaName.value || "Race area", latitude:courseLat?Number(courseLat):latitude, longitude:courseLon?Number(courseLon):longitude, radius_nm: radiusNm };
  try {if(courseLat)localStorage.setItem('sailing-course-v1',JSON.stringify(state.selectedRaceArea));else localStorage.removeItem('sailing-course-v1');}catch(_){}
  clearWindMapOverlay();
  renderVenuePoint();
  renderRaceAreas();
  statusEl.textContent = `Venue set at ${latitude.toFixed(4)}, ${longitude.toFixed(4)}.`;
}

function clearWindMapOverlay() {
  if (state.windLayer) {
    state.windLayer.remove();
    state.windLayer = null;
  }
  state.windMaps = [];
  windMapTime.disabled = true;
  windMapTime.innerHTML = "<option>No forecast</option>";
}

function renderVenuePoint() {
  if (!state.selectedVenue) {
    return;
  }
  const latlng = [state.selectedVenue.latitude, state.selectedVenue.longitude];
  if (!state.venueMarker) {
    state.venueMarker = L.marker(latlng, { draggable: true }).addTo(map);
    state.venueMarker.on("dragend", () => {
      const point = state.venueMarker.getLatLng();
      setVenuePoint(point.lat, point.lng);
    });
  } else {
    state.venueMarker.setLatLng(latlng);
  }
  state.venueMarker.bindPopup(`<strong>${escapeHtml(state.selectedVenue.name)}</strong><br>Drag marker or click map to move venue.`);
}

function setReferencePoint(latitude,longitude) {
  referenceLatitude.value=Number(latitude).toFixed(4);
  referenceLongitude.value=Number(longitude).toFixed(4);
  updateReferenceFromInputs();
}

function updateReferenceFromInputs() {
  // Moving the point invalidates the exposure confirmation for its old location.
  document.querySelector("input[name='reference_exposed']").checked=false;
  const lat=referenceLatitude.value.trim(),lon=referenceLongitude.value.trim();
  const latitude=Number(lat),longitude=Number(lon);
  if(!lat||!lon||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180) {
    if(state.referenceMarker){state.referenceMarker.remove();state.referenceMarker=null;}
    statusEl.textContent=lat||lon?'Enter both valid exposed-reference coordinates.':'Exposed reference cleared.';
    return;
  }
  const point=[latitude,longitude];
  if(!state.referenceMarker) {
    state.referenceMarker=L.marker(point,{draggable:true,title:'Exposed reference',icon:L.divIcon({className:'reference-point',iconSize:[26,26],iconAnchor:[13,13],html:'<span style="display:block;width:26px;height:26px;border:2px solid white;border-radius:50%;background:#b75b14;color:white;text-align:center;line-height:22px;font-weight:bold;box-shadow:0 1px 4px #555">R</span>'})}).addTo(map);
    state.referenceMarker.on('dragend',()=>{const p=state.referenceMarker.getLatLng();setReferencePoint(p.lat,p.lng);});
    state.referenceMarker.bindPopup('Exposed wind reference. Drag to move; confirm exposed over-water fetch in the form.');
  } else state.referenceMarker.setLatLng(point);
  statusEl.textContent=`Exposed reference set at ${latitude.toFixed(4)}, ${longitude.toFixed(4)}. Confirm exposed over-water fetch, then generate a new report.`;
}

function renderRaceAreas() {
  state.areaLayers.forEach((layer) => layer.remove());
  state.areaLayers = [];
  if (!state.selectedRaceArea) {
    return;
  }
  const area = state.selectedRaceArea;
  const circle = L.circle([area.latitude, area.longitude], {
    radius: area.radius_nm * 1852,
    color: "#1e6a8d",
    weight: 3,
    fillColor: "#1e6a8d",
    fillOpacity: 0.18,
  }).addTo(map);
  circle.bindPopup(`<strong>${escapeHtml(area.name)}</strong><br>${area.radius_nm} nm race area`);
  const centre=L.marker([area.latitude,area.longitude],{draggable:true,title:'Course centre'}).addTo(map);
  centre.bindPopup('Course centre ? drag to move the forecast location.');
  centre.on('dragend',()=>{const p=centre.getLatLng();courseLatitude.value=p.lat.toFixed(4);courseLongitude.value=p.lng.toFixed(4);updateVenueFromInputs();});
  state.areaLayers.push(circle,centre);
}

async function generateForecast(event) {
  event.preventDefault();
  updateVenueFromInputs();
  if (!state.selectedVenue || !state.selectedRaceArea) {
    if(!state.selectedVenue)statusEl.textContent = "Click the map to set a venue first.";
    return;
  }
  statusEl.textContent = "Fetching Open-Meteo data...";
  printButton.disabled = true;
  const form = new FormData(event.currentTarget);
  const refLat = String(form.get("reference_latitude") || "").trim();
  const refLon = String(form.get("reference_longitude") || "").trim();
  if (Boolean(refLat) !== Boolean(refLon)) {
    statusEl.textContent = "Enter both exposed-reference coordinates, or leave both blank.";
    printButton.disabled = false;
    return;
  }
  const water = String(form.get("water_temperature_c") || "").trim();
  const payload = {
    event: form.get("event") || "Training forecast",
    team: form.get("team") || "",
    issue_time: form.get("issue_time") || "",
    synoptic_chart_url: form.get("synoptic_chart_url") || "",
    venue: {
      name: form.get("venue_name") || "Custom venue",
      latitude: Number(form.get("latitude")),
      longitude: Number(form.get("longitude")),
      timezone: "auto",
    },
    race_area: {
      name: form.get("race_area_name") || "Race area",
      latitude: state.selectedRaceArea.latitude,
      longitude: state.selectedRaceArea.longitude,
      radius_nm: Number(form.get("race_radius_nm") || 2),
    },
    date: form.get("date"),
    start_hour: Number(form.get("start_hour")),
    end_hour: Number(form.get("end_hour")),
    forecast_days: normalizeForecastDays(form.get("forecast_days")),
    model: form.get("model") || AUTO_PRIMARY_MODEL,
    profile_model: form.get("profile_model") || "auto",
    water_temperature_c: water === "" ? null : Number(water),
    course_water: form.get("course_water") === "on",
    reference: refLat && refLon ? {latitude:Number(refLat),longitude:Number(refLon),confirmed_exposed:form.get("reference_exposed") === "on",label:"User-selected exposed reference"} : null,
    area_map_mode: form.get("area_map_mode") || "barbs",
    area_grid_size: normalizeAreaGridSize(form.get("area_grid_size")),
    compare_models: selectedCompareModels(),
  };
  try {
    const result = await buildForecastResult(payload);
    state.reportHtml = result.html;
    const geography=globalThis.lastGeographyPack;
    if(geography){renderGeographyPack(geography);geographyStatus.textContent=`${geography.name||'Geography snapshot'}: ${geography.features.length} shapes; ${geography.coverage_complete?'complete water mask declared by source':'coverage incomplete; shore distances provisional'}.`;}
    else {if(state.geographyLayer){state.geographyLayer.remove();state.geographyLayer=null;}geographyStatus.textContent='No usable geography for this report; see its data limitations.';}

    reportFrame.onload = () => {
      statusEl.textContent = "Report generated. Map images are loading; use Print Report after preview is visible.";
    };
    reportFrame.srcdoc = result.html;
    state.windMaps = result.wind_maps || [];
    renderWindMapTimeOptions();
    renderWindMapOverlay();
    printButton.disabled = false;
    statusEl.textContent = "Report generated. Loading preview...";
  } catch (error) {
    statusEl.textContent = `Forecast failed: ${error.message}`;
  }
}

async function reasoningJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {...options, signal:controller.signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (body.error) throw new Error(body.reason || 'Data service error');
    return body;
  } finally { clearTimeout(timer); }
}

const reasoningTerrainCache = new Map();
async function fetchReasoningTerrain(location, waterConfirmed=false) {
  const engine=globalThis.ForecastReasoning,geo=globalThis.BrowserGeography;
  const key=`${location.latitude.toFixed(4)},${location.longitude.toFixed(4)},${Boolean(waterConfirmed)}`;
  if(reasoningTerrainCache.has(key)){const cached=reasoningTerrainCache.get(key);globalThis.lastGeographyPack=cached.geography;globalThis.lastTerrainResult=cached;return cached;}
  globalThis.lastGeographyPack=null;globalThis.lastTerrainResult=null;
  const points=engine.terrainPoints(location.latitude,location.longitude);
  const imported=globalThis.activeGeographyPack;
  const local=imported&&geo.inBox(imported.bbox,[location.longitude,location.latitude])?imported:null;
  const corners=[engine.destination(location.latitude,location.longitude,225,9),engine.destination(location.latitude,location.longitude,45,9)];
  const bbox=[corners[0].longitude,corners[0].latitude,corners[1].longitude,corners[1].latitude];
  const box=`${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]}`;
  const query=`[out:json][timeout:10];(way(${box})["natural"="coastline"];nwr(${box})["natural"="water"];nwr(${box})["natural"="wood"];nwr(${box})["landuse"="forest"];nwr(${box})["landuse"~"residential|industrial|commercial|retail"];nwr(${box})["place"="island"];);out geom;`;
  const localElevations=points.map(p=>geo.elevation(local,[p.longitude,p.latitude]));
  const requests=await Promise.allSettled([
    localElevations.every(Number.isFinite)?Promise.resolve({elevation:localElevations}):reasoningJson(`https://api.open-meteo.com/v1/elevation?${new URLSearchParams({latitude:points.map(p=>p.latitude.toFixed(5)).join(','),longitude:points.map(p=>p.longitude.toFixed(5)).join(',')})}`),
    local?Promise.resolve(local):reasoningJson(`https://overpass-api.de/api/interpreter?${new URLSearchParams({data:query})}`).then(data=>geo.fromOverpass(data,bbox)),
  ]);
  const result={samples:[],features:[],features_available:false,warnings:[],origin_elevation_m:null,location,water_confirmed:Boolean(waterConfirmed),geography:null,elevation_source:'Copernicus GLO-90 via Open-Meteo'};
  if(imported&&!local)result.warnings.push('Course is outside the imported geography extent; using the automatic scan.');
  if(requests[0].status==='fulfilled') {
    const elevations=requests[0].value.elevation||[];
    result.origin_elevation_m=Number.isFinite(localElevations[0])?localElevations[0]:(Number.isFinite(elevations[0])?elevations[0]:null);
    result.samples=points.slice(1).map((p,i)=>({...p,elevation_m:Number.isFinite(localElevations[i+1])?localElevations[i+1]:(Number.isFinite(elevations[i+1])?elevations[i+1]:null)}));
  } else {
    result.origin_elevation_m=Number.isFinite(localElevations[0])?localElevations[0]:null;
    result.samples=points.slice(1).map((p,i)=>({...p,elevation_m:localElevations[i+1]}));
    result.warnings.push(`Terrain elevation service unavailable (${requests[0].reason?.message||'request failed'}); only local terrain coverage can be used.`);
  }
  if(local?.elevation_samples?.length&&!local.elevation_grid)result.elevation_source=local.elevation_samples_source+' (saved sample positions; unsampled terrain is unknown)';
  if(local?.elevation_grid) {
    result.elevation_source=local.elevation_grid.source+(localElevations.every(Number.isFinite)?'':' (partial coverage; GLO-90 fallback where available)');
    const origin=geo.elevation(local,[location.longitude,location.latitude]);if(Number.isFinite(origin))result.origin_elevation_m=origin;
    for(let bearing=0;bearing<360;bearing+=22.5)for(let distance=50;distance<=11112;distance+=50) {
      const p=engine.destination(location.latitude,location.longitude,bearing,distance/1852),height=geo.elevation(local,[p.longitude,p.latitude]);
      if(Number.isFinite(height))result.samples.push({...p,bearing_deg:bearing,distance_nm:distance/1852,elevation_m:height});
    }
  }
  if(requests[1].status==='fulfilled') {
    result.geography=requests[1].value;
    if(!result.geography.features.length&&result.geography.coverage_complete!==true)result.warnings.push('No shoreline or obstacle shapes in this snapshot; only available DEM heights can inform Venue Effects.');
    // This flag means usable footprints, never a complete map or verified open fetch.
    result.features_available=result.geography.features.some(f=>['island','woodland','built-up roughness'].includes(f.properties.kind));
    globalThis.lastGeographyPack=result.geography;
    if(!result.geography.coverage_complete)result.warnings.push('Shoreline/land-cover coverage is not certified complete. Mapped shore distances are provisional, not verified unobstructed fetch.');
  } else result.warnings.push(`Full shoreline and obstacle geometry unavailable (${requests[1].reason?.message||'request failed'}); shelter and water fetch remain unresolved.`);
  if(result.samples.some(p=>p.elevation_m!=null)&&result.geography)reasoningTerrainCache.set(key,result);
  globalThis.lastTerrainResult=result;
  return result;
}

async function fetchReasoningReference(payload, context) {
  if(!payload.reference)return null;
  const ref=payload.reference;
  if(!Number.isFinite(ref.latitude)||!Number.isFinite(ref.longitude)||Math.abs(ref.latitude)>90||Math.abs(ref.longitude)>180)throw new Error('Invalid exposed-reference coordinates');
  const location=payload.race_area||payload.venue;
  const geometry=globalThis.ForecastReasoning.geometry(location.latitude,location.longitude,ref.latitude,ref.longitude);
  if(geometry.distance_nm*1.852<1||geometry.distance_nm*1.852>50)throw new Error('Exposed reference must be between 1 and 50 km from the sailing area');
  const params={latitude:ref.latitude,longitude:ref.longitude,timezone:context.hours?.[0]?.grid_timezone||payload.venue.timezone||'auto',start_date:payload.date,end_date:forecastEndDate(payload.date,payload.forecast_days),models:context.model,wind_speed_unit:'kn',hourly:'wind_speed_10m,wind_direction_10m,wind_gusts_10m'};
  const data=await reasoningJson(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams(params)}`);
  if(data.timezone && context.timezone && data.timezone!==context.timezone)throw new Error('Reference and local timestamps use different timezones');
  const hourly=data.hourly||{};
  const hours=(hourly.time||[]).map((time_text,i)=>({time_text,wind_speed_10m:valueAt(hourly,'wind_speed_10m',i),wind_direction_10m:valueAt(hourly,'wind_direction_10m',i),wind_gust_10m:valueAt(hourly,'wind_gusts_10m',i)})).filter(h=>Number.isFinite(h.wind_speed_10m)&&Number.isFinite(h.wind_direction_10m));
  const base=(context.hours||[]).find(h=>Number.isFinite(h.grid_latitude)&&Number.isFinite(h.grid_longitude));
  const sameGrid=base&&Number.isFinite(data.latitude)&&Number.isFinite(data.longitude)?Math.abs(base.grid_latitude-data.latitude)<1e-5&&Math.abs(base.grid_longitude-data.longitude)<1e-5:null;
  return {...ref,model:context.model,hours,distance_km:geometry.distance_nm*1.852,same_grid_cell:sameGrid};
}

async function addForecastReasoning(payload, result) {
  const engine=globalThis.ForecastReasoning;
  if(!result.reasoning_context || !engine)return result;
  statusEl.textContent='Comparing sounding evolution, exposed wind and upwind terrain...';
  const context=result.reasoning_context;
  const profiles=context.profiles||[];
  if(Number.isFinite(payload.water_temperature_c))profiles.forEach(p=>{p.water_temperature_c=payload.water_temperature_c;p.water_temperature_source='measured';});
  const warnings=[];
  const requests=await Promise.allSettled([fetchReasoningTerrain(payload.race_area||payload.venue,payload.course_water),fetchReasoningReference(payload,context)]);
  const terrain=requests[0].status==='fulfilled'?requests[0].value:null;
  const reference=requests[1].status==='fulfilled'?requests[1].value:null;
  if(requests[0].status==='rejected')warnings.push(`Terrain scan unavailable: ${requests[0].reason.message}`);
  if(requests[1].status==='rejected')warnings.push(`Exposed reference unavailable: ${requests[1].reason.message}`);
  if(terrain?.warnings)warnings.push(...terrain.warnings);
  const reasoning=engine.analyze({...context,profiles,terrain,reference,warnings,water_override:Number.isFinite(payload.water_temperature_c)});
  const centre=payload.race_area||payload.venue;
  const briefing=engine.render(reasoning,escapeHtml).replace('<h2>Interpreted sailing forecast</h2>',`<h2>Interpreted sailing forecast</h2><p class="map-caption">Course centre: ${centre.latitude.toFixed(4)}, ${centre.longitude.toFixed(4)}. Terrain source: ${escapeHtml(terrain?.elevation_source||'unavailable')}.</p>`);
  const venueNotes=engine.venueEffects(terrain,context.hours||[]);
  const venueAnalysis='<div class="browser-venue-effects"><h3>Terrain and geography assessment</h3><ul>'+venueNotes.map(note=>`<li>${escapeHtml(note)}</li>`).join('')+'</ul></div>';
  let html=result.html.replace(/<h2>Venue Effects<\/h2>/,'<h2>Venue Effects</h2>'+venueAnalysis);
  // Keep the original model report visible first, followed by the sounding
  // plots and interpreted briefing. Report sections do not nest sections.
  let plots='';
  const plotStart=html.indexOf('<section class="panel profile-section"');
  if(plotStart>=0) {
    const plotEnd=html.indexOf('</section>',plotStart);
    if(plotEnd>=0) {plots=html.slice(plotStart,plotEnd+10);html=html.slice(0,plotStart)+html.slice(plotEnd+10);}
  }
  if(plots && !plots.includes('What this sounding means')) {
    const targetHour=Math.round((payload.start_hour+payload.end_hour)/2);
    const selected=profiles.find(p=>p.key===`${payload.date}T${String(targetHour).padStart(2,'0')}:00`);
    if(selected&&globalThis.ForecastStory) {
      const explanation='<h3>What this sounding means</h3>'+globalThis.ForecastStory.explainProfile(selected,Number.isFinite(payload.water_temperature_c)).map(text=>`<p>${escapeHtml(text)}</p>`).join('');
      plots=plots.replace('<details>',explanation+'<details>');
    }
  }
  if(html.includes('<footer')) {
    html=html.replace('<footer',plots+briefing+'<footer');
  } else if(html.includes('</body>')) html=html.replace('</body>',plots+briefing+'</body>');
  else html+=plots+briefing;
  html=html.replace('</head>','<style>.reasoning-section{border-left:5px solid #1e6a8d}.reasoning-section details{margin:10px 0}.reasoning-section summary{cursor:pointer;font-weight:bold}.reasoning-section table{font-size:12px}.weather-story h4{font-size:16px;margin:20px 0 8px}.weather-story p{max-width:82ch}.story-overview{font-size:16px}.story-timeline{margin:14px 0}.technical-forecast,.baseline-forecast{margin:18px 0}.baseline-forecast>summary,.technical-forecast>summary{cursor:pointer;font-weight:bold;padding:10px;background:#eef3f5}@media print{.reasoning-section{break-inside:auto!important}.reasoning-section details{break-inside:avoid}}</style></head>');
  return {...result,html,reasoning};
}

async function buildForecastResult(payload) {
  statusEl.textContent = "Generating forecast with local Python analysis...";
  try {
    const response = await fetch("/api/forecast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const result = await response.json();
      return addForecastReasoning(payload, {
        ...result,
        wind_maps: normalizeWindMaps(result.wind_maps || []),
      });
    }
    if (!isStaticApiUnavailable(response)) {
      const message = await forecastApiErrorMessage(response);
      throw new Error(message);
    }
  } catch (error) {
    if (!isFetchFailure(error)) {
      throw error;
    }
  }

  statusEl.textContent = "Local Python API unavailable; using browser-only static forecast...";
  return addForecastReasoning(payload, await buildStaticForecastResult(payload));
}

async function forecastApiErrorMessage(response) {
  try {
    const payload = await response.json();
    if (payload.error) {
      return payload.error;
    }
  } catch (_error) {
    // Static hosts usually return an HTML 404 page for /api/forecast.
  }
  return `Local forecast API failed with HTTP ${response.status}.`;
}

function isStaticApiUnavailable(response) {
  return response.status === 404 || response.status === 405;
}

function isFetchFailure(error) {
  return error instanceof TypeError;
}

function normalizeWindMaps(windMaps) {
  return windMaps.map((windMap, index) => ({
    ...windMap,
    key: windMap.key || `${windMap.time_label || "wind-map"}-${windMap.hour ?? index}`,
  }));
}

async function buildStaticForecastResult(payload) {
  const weatherLocation={...payload.venue,...payload.race_area};
  const [resolvedModel, hours, preloadedMaps, mapWarning] = await fetchPrimaryForecast(weatherLocation, payload.date, payload.model, payload.forecast_days, payload.race_area, payload.area_grid_size);
  statusEl.textContent = `Primary model ${resolvedModel} loaded. Fetching GFS boundary layer...`;
  const boundaryLayerResult = await fetchBoundaryLayerForecast(weatherLocation, payload.date, payload.forecast_days);
  const blendedHours = applyBoundaryLayerSource(hours, boundaryLayerResult.hours);
  statusEl.textContent = "Fetching comparison models...";
  const raceHours = blendedHours.filter((hour) => payload.start_hour <= hour.time.getHours() && hour.time.getHours() <= payload.end_hour);
  if (!raceHours.length) {
    throw new Error("No forecast data found for the requested race window.");
  }
  const comparisonModels = payload.compare_models.filter((item) => ![payload.model, resolvedModel, AUTO_PRIMARY_MODEL].includes(item));
  const comparisonRuns = await fetchModelRuns(weatherLocation, payload.date, comparisonModels, payload.start_hour, payload.end_hour, payload.forecast_days);
  const modelRuns = [{ name: resolvedModel, hours: raceHours }, ...comparisonRuns.runs];
  statusEl.textContent = "Fetching race-area wind maps...";
  let areaMaps = preloadedMaps || [];
  let areaMapWarning = mapWarning || null;
  if (!preloadedMaps && !mapWarning) {
    try {
      areaMaps = await fetchAreaMaps(payload.race_area, payload.date, payload.forecast_days, AREA_MAP_HOURS, resolvedModel, payload.area_grid_size);
    } catch (error) {
      areaMapWarning = `Area wind maps unavailable from ${resolvedModel}: ${error.message}. The selected point may be inside the model domain while part of the surrounding area is outside. Try UKMO UKV, UKMO Seamless or Best Match.`;
    }
  }
  if (areaMapWarning) comparisonRuns.unavailable.push(areaMapWarning);
  const profileModel = (payload.profile_model && payload.profile_model !== 'auto') ? payload.profile_model : (resolvedModel.startsWith('ukmo_') ? resolvedModel : PROFILE_MODEL);
  statusEl.textContent = `Fetching ${profileModel} sounding profiles...`;
  const profiles = await fetchProfiles(payload.race_area || payload.venue, payload.date, payload.forecast_days, profileModel);
  const waterByTime = new Map(hours.map(hour => [hour.time_text,hour.sea_surface_temperature]));
  profiles.forEach(profile => { profile.water_temperature_c = Number.isFinite(payload.water_temperature_c) ? payload.water_temperature_c : (waterByTime.get(profile.key) ?? null); profile.water_temperature_source=Number.isFinite(payload.water_temperature_c)?'measured':'model'; });
  const forecast = analyzeForecast(payload, resolvedModel, raceHours, modelRuns, comparisonRuns.unavailable, areaMaps, profiles, boundaryLayerResult);
  return {
    html: renderForecastHtml(forecast),
    reasoning_context: {model:resolvedModel,hours:raceHours,profiles,model_runs:modelRuns},
    wind_maps: areaMaps.map((areaMap) => ({
      key: areaMap.key,
      date: areaMap.date,
      hour: areaMap.hour,
      time_label: areaMap.time_label,
      points: areaMap.points,
    })),
  };
}

async function fetchBoundaryLayerForecast(venue, forecastDate, forecastDays) {
  try {
    const weather = await openMeteoJson("https://api.open-meteo.com/v1/forecast", {
      latitude: venue.latitude,
      longitude: venue.longitude,
      timezone: venue.timezone || "auto",
      start_date: forecastDate,
      end_date: forecastEndDate(forecastDate, forecastDays),
      hourly: "boundary_layer_height",
      models: BOUNDARY_LAYER_MODEL,
    });
    const hours = mergeBoundaryLayerHourly(weather.hourly);
    if (!hours.some((hour) => hour.boundary_layer_height != null)) {
      return {
        model: BOUNDARY_LAYER_MODEL,
        hours: [],
        unavailable: `${BOUNDARY_LAYER_MODEL}: boundary layer unavailable (no hourly values)`,
      };
    }
    return {
      model: BOUNDARY_LAYER_MODEL,
      hours,
      unavailable: null,
    };
  } catch (error) {
    return {
      model: BOUNDARY_LAYER_MODEL,
      hours: [],
      unavailable: `${BOUNDARY_LAYER_MODEL}: boundary layer unavailable (${error.message})`,
    };
  }
}

function mergeBoundaryLayerHourly(weather) {
  return (weather?.time || []).map((timeText, index) => ({
    time_text: timeText,
    boundary_layer_height: valueAt(weather, "boundary_layer_height", index),
  }));
}

function applyBoundaryLayerSource(hours, boundaryLayerHours) {
  const boundaryByTime = new Map((boundaryLayerHours || []).map((hour) => [hour.time_text, hour.boundary_layer_height]));
  return hours.map((hour) => {
    if (!boundaryByTime.has(hour.time_text)) {
      return { ...hour, boundary_layer_height: null, boundary_layer_model: null };
    }
    return {
      ...hour,
      boundary_layer_height: boundaryByTime.get(hour.time_text),
      boundary_layer_model: BOUNDARY_LAYER_MODEL,
    };
  });
}

async function fetchPrimaryForecast(venue, forecastDate, requestedModel, forecastDays, raceArea = null, gridSize = DEFAULT_AREA_GRID_SIZE) {
  if (requestedModel !== AUTO_PRIMARY_MODEL) {
    return [requestedModel, await fetchForecast(venue, forecastDate, requestedModel, forecastDays)];
  }
  const failures = [];
  for (const model of HIGHEST_RESOLUTION_MODEL_ORDER) {
    try {
      const hours = await fetchForecast(venue, forecastDate, model, forecastDays);
      if (hours.length) {
        // A coastal point can lie inside a regional domain while its map grid
        // crosses the boundary. Reuse these maps when the entire request works.
        let maps;
        if (raceArea) {
          try {
            maps = await fetchAreaMaps(raceArea, forecastDate, forecastDays, AREA_MAP_HOURS, model, gridSize);
          } catch (error) {
            if (/no data is available for this location/i.test(error.message)) {
              failures.push(`${model}: surrounding area crosses model coverage`);
              continue;
            }
            return [model, hours, undefined, `Area wind maps unavailable from ${model}: ${error.message}`];
          }
        }
        return [model, hours, maps];
      }
      failures.push(`${model}: no hourly data`);
    } catch (error) {
      failures.push(`${model}: ${error.message}`);
    }
  }
  throw new Error(`No explicit Open-Meteo model was available. ${failures.slice(0, 4).join("; ")}`);
}

async function fetchForecast(venue, forecastDate, model, forecastDays) {
  const weatherParams = {
    latitude: venue.latitude,
    longitude: venue.longitude,
    timezone: venue.timezone || "auto",
    start_date: forecastDate,
    end_date: forecastEndDate(forecastDate, forecastDays),
    wind_speed_unit: "kn",
    hourly: WEATHER_HOURLY.join(","),
  };
  if (model) {
    weatherParams.models = model;
  }
  const weather = await openMeteoJson("https://api.open-meteo.com/v1/forecast", weatherParams);
  let marine = null;
  try {
    marine = await openMeteoJson("https://marine-api.open-meteo.com/v1/marine", {
      latitude: venue.latitude,
      longitude: venue.longitude,
      timezone: venue.timezone || "auto",
      start_date: forecastDate,
      end_date: forecastEndDate(forecastDate, forecastDays),
      length_unit: "metric",
      cell_selection: "sea",
      hourly: MARINE_HOURLY.join(","),
    });
  } catch {
    marine = null;
  }
  return mergeHourly(weather.hourly, marine ? marine.hourly : null).filter((hour,index)=>Number.isFinite(valueAt(weather.hourly,"wind_speed_10m",index))&&Number.isFinite(valueAt(weather.hourly,"wind_direction_10m",index))).map(hour=>({...hour,grid_latitude:weather.latitude,grid_longitude:weather.longitude,grid_timezone:weather.timezone}));
}

async function openMeteoJson(baseUrl, params) {
  const url = `${baseUrl}?${new URLSearchParams(params).toString().replaceAll("%2C", ",")}`;
  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.reason || body.error || response.statusText);
  }
  return body;
}

function mergeHourly(weather, marine) {
  const marineByTime = new Map();
  if (marine) {
    (marine.time || []).forEach((time, index) => marineByTime.set(time, index));
  }
  return (weather.time || []).map((timeText, index) => {
    const marineIndex = marineByTime.get(timeText);
    return {
      time: new Date(timeText),
      time_text: timeText,
      temperature_2m: valueAt(weather, "temperature_2m", index),
      precipitation: valueAt(weather, "precipitation", index),
      sea_level_pressure: valueAt(weather, "pressure_msl", index),
      cloud_cover: valueAt(weather, "cloud_cover", index),
      cloud_cover_low: valueAt(weather, "cloud_cover_low", index),
      wind_speed_10m: valueAt(weather, "wind_speed_10m", index) || 0,
      wind_direction_10m: valueAt(weather, "wind_direction_10m", index) || 0,
      wind_gust_10m: valueAt(weather, "wind_gusts_10m", index) || 0,
      shortwave_radiation: valueAt(weather, "shortwave_radiation", index),
      cape: valueAt(weather, "cape", index),
      boundary_layer_height: valueAt(weather, "boundary_layer_height", index),
      wind_speed_925hpa: valueAt(weather, "wind_speed_925hPa", index),
      wind_direction_925hpa: valueAt(weather, "wind_direction_925hPa", index),
      sea_surface_temperature: marineValueAt(marine, marineIndex, "sea_surface_temperature"),
      wave_height: marineValueAt(marine, marineIndex, "wave_height"),
      wave_direction: marineValueAt(marine, marineIndex, "wave_direction"),
      wave_period: marineValueAt(marine, marineIndex, "wave_period"),
      ocean_current_velocity: marineValueAt(marine, marineIndex, "ocean_current_velocity"),
      ocean_current_direction: marineValueAt(marine, marineIndex, "ocean_current_direction"),
    };
  });
}

async function fetchModelRuns(venue, forecastDate, models, startHour, endHour, forecastDays) {
  const runs = [];
  const unavailable = [];
  for (const model of models) {
    try {
      const hours = (await fetchForecast(venue, forecastDate, model, forecastDays))
        .filter((hour) => startHour <= hour.time.getHours() && hour.time.getHours() <= endHour);
      if (hours.length) {
        runs.push({ name: model, hours });
      }
    } catch (error) {
      unavailable.push(`${model}: unavailable (${error.message})`);
    }
  }
  return { runs, unavailable };
}

async function fetchAreaMaps(raceArea, forecastDate, forecastDays, targetHours, model, gridSize) {
  const points = gridPoints(raceArea, gridSize);
  const batches = chunked(points, 180);
  const targets = areaMapTargets(forecastDate, forecastDays, targetHours);
  const mapsByKey = new Map(targets.map((target) => [target.key, []]));
  for (const batch of batches) {
    const batchMaps = await fetchAreaMapsBatch(batch, forecastDate, forecastEndDate(forecastDate, forecastDays), targets, model);
    batchMaps.forEach((areaMap) => {
      mapsByKey.get(areaMap.key).push(...areaMap.points);
    });
  }
  return targets.map((target) => ({ ...target, points: mapsByKey.get(target.key) || [] }));
}

async function fetchAreaMapsBatch(points, forecastDate, endDate, targets, model) {
  const params = {
    latitude: points.map(([latitude]) => latitude.toFixed(5)).join(","),
    longitude: points.map(([, longitude]) => longitude.toFixed(5)).join(","),
    timezone: "auto",
    start_date: forecastDate,
    end_date: endDate,
    wind_speed_unit: "kn",
    hourly: "wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,pressure_msl",
  };
  if (model) {
    params.models = model;
  }
  const weather = await openMeteoJson("https://api.open-meteo.com/v1/forecast", params);
  const locations = Array.isArray(weather) ? weather : [weather];
  return targets.map((target) => {
    const mapPoints = [];
    points.forEach(([latitude, longitude], pointIndex) => {
      const location = locations[pointIndex];
      if (!location || !location.hourly) {
        return;
      }
      const hourly = location.hourly;
      const index = closestDateHourIndex(hourly.time || [], target.date, target.hour);
      mapPoints.push({
        latitude,
        longitude,
        wind_direction_10m: valueAt(hourly, "wind_direction_10m", index) || 0,
        wind_speed_10m: valueAt(hourly, "wind_speed_10m", index) || 0,
        wind_gust_10m: valueAt(hourly, "wind_gusts_10m", index) || 0,
        cloud_cover: valueAt(hourly, "cloud_cover", index),
        sea_level_pressure: valueAt(hourly, "pressure_msl", index),
      });
    });
    return { ...target, points: mapPoints };
  });
}

async function fetchProfiles(location, forecastDate, forecastDays, profileModel = PROFILE_MODEL) {
  const hourlyVariables = [];
  PROFILE_PRESSURE_LEVELS.forEach((level) => {
    hourlyVariables.push(
      `temperature_${level}hPa`,
      `relative_humidity_${level}hPa`,
      `wind_speed_${level}hPa`,
      `wind_direction_${level}hPa`,
      `geopotential_height_${level}hPa`,
    );
  });
  try {
    const weather = await openMeteoJson("https://api.open-meteo.com/v1/forecast", {
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: "auto",
      start_date: forecastDate,
      end_date: forecastEndDate(forecastDate, forecastDays),
      wind_speed_unit: "kn",
      hourly: [...hourlyVariables, "surface_pressure", "temperature_2m", "relative_humidity_2m", "wind_speed_10m", "wind_direction_10m"].join(","),
      models: profileModel,
    });
    const hourly = weather.hourly || {};
    return (hourly.time || []).map((timeText, index) => {
      let levels = PROFILE_PRESSURE_LEVELS.map((level) => ({
        pressure_hpa: level,
        temperature_c: valueAt(hourly, `temperature_${level}hPa`, index),
        relative_humidity_pct: valueAt(hourly, `relative_humidity_${level}hPa`, index),
        wind_speed_kt: valueAt(hourly, `wind_speed_${level}hPa`, index),
        wind_direction_deg: valueAt(hourly, `wind_direction_${level}hPa`, index),
        geopotential_height_m: valueAt(hourly, `geopotential_height_${level}hPa`, index),
      })).filter((level) => (
        level.temperature_c != null ||
        level.relative_humidity_pct != null ||
        level.wind_speed_kt != null ||
        level.wind_direction_deg != null
      ));
      const surfacePressure = valueAt(hourly, "surface_pressure", index);
      if (surfacePressure != null) {
        levels = levels.filter(level => level.pressure_hpa < surfacePressure);
        levels.unshift({pressure_hpa:surfacePressure,
          temperature_c:valueAt(hourly,"temperature_2m",index),
          relative_humidity_pct:valueAt(hourly,"relative_humidity_2m",index),
          wind_speed_kt:valueAt(hourly,"wind_speed_10m",index),
          wind_direction_deg:valueAt(hourly,"wind_direction_10m",index),
          geopotential_height_m:weather.elevation ?? null, is_surface:true});
      }
      return {
        key: timeText,
        time_label: profileTimeLabel(timeText),
        model_name: profileModel,
        latitude: location.latitude,
        longitude: location.longitude,
        levels,
      };
    }).filter((profile) => profile.levels.filter(l => l.temperature_c != null).length >= 2);
  } catch (error) {
    return [{
      key: "profile-unavailable",
      time_label: "Unavailable",
      model_name: profileModel,
      latitude: location.latitude,
      longitude: location.longitude,
      levels: [],
      error: error.message,
    }];
  }
}

function analyzeForecast(payload, modelName, raceHours, modelRuns, unavailableModels, areaMaps, profiles, boundaryLayerResult) {
  const sailingHours = raceHours.map((hour) => analyzeHour(hour));
  const [executiveHours, executiveModel] = executiveSourceHours(modelRuns, raceHours, modelName);
  const executiveSailingHours = executiveHours.map((hour) => analyzeHour(hour));
  const dayType = typeOfDay(raceHours);
  return {
    event: payload.event,
    team: payload.team,
    issue_time: payload.issue_time,
    synoptic_chart_url: payload.synoptic_chart_url,
    forecast_days: payload.forecast_days,
    start_hour: payload.start_hour,
    venue: payload.venue,
    race_area: payload.race_area,
    forecast_date: payload.date,
    race_window: `${String(payload.start_hour).padStart(2, "0")}00-${String(payload.end_hour).padStart(2, "0")}00 local`,
    model_name: modelName,
    boundary_layer_model: boundaryLayerResult?.hours?.length ? boundaryLayerResult.model : null,
    boundary_layer_unavailable: boundaryLayerResult?.unavailable || null,
    profile_model: profiles?.[0]?.model_name || ((payload.profile_model && payload.profile_model !== "auto") ? payload.profile_model : (modelName.startsWith("ukmo_") ? modelName : PROFILE_MODEL)),
    type_of_day: dayType,
    confidence: confidence(raceHours),
    executive_summary: summary(dayType, executiveSailingHours, executiveHours, executiveModel),
    meteorology: meteorology(raceHours, areaMaps),
    local_effects: localEffects(payload.race_area, raceHours),
    hours: sailingHours,
    source_hours: raceHours,
    area_maps: areaMaps,
    area_map_mode: payload.area_map_mode,
    model_summaries: [...summarizeModelRuns(modelRuns.slice(1), unavailableModels, boundaryLayerResult), "Static GitHub Pages build: Open-Meteo is fetched directly from the browser."],
    marine_summary: marineSummary(raceHours),
    model_runs: modelRuns,
    profiles,
  };
}

function analyzeHour(hour) {
  const meanDir = roundedDirection(hour.wind_direction_10m);
  const gustDelta = Math.max(1, hour.wind_gust_10m - hour.wind_speed_10m);
  const cloud = hour.cloud_cover || 0;
  const instability = (hour.cape || 0) > 100 ? 1 : 0;
  const spread = clamp(6 + gustDelta * 1.6 + cloud / 18 + instability * 4, 8, 28);
  const lullDelta = clamp(gustDelta * 0.55 + cloud / 35, 1, 8);
  const speedSpread = clamp(gustDelta * 0.55 + cloud / 45, 1.5, 5.5);
  return {
    time_label: hour.timeText || hour.time_text.slice(11, 13) + "00",
    twd_mean: meanDir,
    twd_min: roundedDirection(meanDir - spread, 5),
    twd_max: roundedDirection(meanDir + spread, 5),
    tws_mean: Math.round(hour.wind_speed_10m),
    tws_min: Math.max(0, Math.round(hour.wind_speed_10m - speedSpread)),
    tws_max: Math.round(hour.wind_speed_10m + speedSpread),
    gust: Math.round(hour.wind_gust_10m),
    lull: Math.max(0, Math.round(hour.wind_speed_10m - lullDelta)),
    phase: phase(hour, gustDelta, spread),
    note: hourNote(hour, gustDelta),
  };
}

function phase(hour, gustDelta, spread) {
  if (hour.wind_speed_10m < 6) {
    return "patchy";
  }
  if (spread > 20) {
    return "shifty";
  }
  if (gustDelta >= 5) {
    return "gust-led";
  }
  if (hour.wind_direction_925hpa != null && angularDifference(hour.wind_direction_10m, hour.wind_direction_925hpa) > 35) {
    return "thermal bend";
  }
  return "steady";
}

function hourNote(hour, gustDelta) {
  const notes = [];
  if (hour.wind_direction_925hpa != null && angularDifference(hour.wind_direction_10m, hour.wind_direction_925hpa) > 35) {
    notes.push("surface breeze is bent away from gradient");
  }
  if ((hour.cloud_cover || 0) > 60) {
    notes.push("cloud may soften pressure");
  }
  if (gustDelta >= 5) {
    notes.push("noticeable gust-lull spread");
  }
  if (hour.wind_speed_10m < 6) {
    notes.push("look for pressure patches");
  }
  return notes.length ? notes.join("; ") : "normal phase range";
}

function executiveSourceHours(modelRuns, fallbackHours, primaryModelName) {
  if (!modelRuns.length) {
    return [fallbackHours, null];
  }
  const primary = modelRuns.find((run) => run.name === primaryModelName && run.hours.length);
  if (primary) {
    return [primary.hours, primary.name];
  }
  const preferredOrder = [
    "ukmo_uk_deterministic_2km",
    "meteofrance_arome_france_hd",
    "meteofrance_arome_france",
    "meteofrance_arpege_europe",
    "ukmo_global_deterministic_10km",
    "meteofrance_arpege_world",
    "ecmwf_ifs025",
    "icon_global",
    "ecmwf_ifs04",
    "gfs_seamless",
  ];
  for (const modelName of preferredOrder) {
    const run = modelRuns.find((item) => item.name === modelName && item.hours.length);
    if (run) {
      return [run.hours, run.name];
    }
  }
  const first = modelRuns.find((run) => run.hours.length);
  return first ? [first.hours, first.name] : [fallbackHours, null];
}

function typeOfDay(hours) {
  const avgSpeed = mean(hours.map((hour) => hour.wind_speed_10m));
  const avgCloud = mean(hours.map((hour) => hour.cloud_cover || 0));
  const avgRadiation = mean(hours.map((hour) => hour.shortwave_radiation || 0));
  const thermalTurn = angularDifference(hours[0].wind_direction_10m, hours[hours.length - 1].wind_direction_10m);
  const gradientGap = mean(hours.filter((hour) => hour.wind_direction_925hpa != null).map((hour) => angularDifference(hour.wind_direction_10m, hour.wind_direction_925hpa))) || 0;
  if (avgSpeed < 6 && avgRadiation > 350) {
    return "light thermal / patchy pressure day";
  }
  if (thermalTurn > 25 && gradientGap > 25) {
    return "thermal-bend day over a separate gradient";
  }
  if (avgCloud > 65) {
    return "cloud-modulated gradient day";
  }
  if (avgSpeed >= 14 && gradientGap < 25) {
    return "gradient-dominant day";
  }
  return "mixed gradient and thermal day";
}

function confidence(hours) {
  const directionStd = pstdev(hours.map((hour) => hour.wind_direction_10m));
  const avgCloud = mean(hours.map((hour) => hour.cloud_cover || 0));
  const avgSpeed = mean(hours.map((hour) => hour.wind_speed_10m));
  let score = 8;
  if (directionStd > 25) score -= 2;
  if (avgCloud > 60) score -= 1;
  if (avgSpeed < 6) score -= 2;
  if (angularDifference(hours[0].wind_direction_10m, hours[hours.length - 1].wind_direction_10m) > 35) score -= 1;
  const label = score >= 7 ? "high" : score >= 5 ? "moderate" : "low";
  return `${label} (${score}/10)`;
}

function summary(type, sailingHours, sourceHours, modelName) {
  const start = sailingHours[0];
  const end = sailingHours[sailingHours.length - 1];
  const avgGustDelta = mean(sourceHours.map((hour) => hour.wind_gust_10m - hour.wind_speed_10m));
  const trend = end.tws_mean > start.tws_mean + 2 ? "building" : end.tws_mean < start.tws_mean - 2 ? "easing" : "fairly level";
  const bend = directionTrend(start.twd_mean, end.twd_mean);
  const source = modelName ? ` using ${modelName}` : "";
  return `${capitalize(type)}${source}. Breeze starts around ${padDir(start.twd_mean)} at ${start.tws_mean} kt and finishes around ${padDir(end.twd_mean)} at ${end.tws_mean} kt; speed trend is ${trend}, direction trend is ${bend}. Expected gust-lull delta is about ${Math.round(avgGustDelta)} kt, with the largest tactical value in pressure differences when the breeze is under 8 kt or cloud increases.`;
}

function meteorology(hours, areaMaps) {
  const avgSurfaceDir = circularMean(hours.map((hour) => hour.wind_direction_10m));
  const avgSurfaceSpeed = mean(hours.map((hour) => hour.wind_speed_10m));
  const gradientHours = hours.filter((hour) => hour.wind_direction_925hpa != null && hour.wind_speed_925hpa != null);
  const avgCloud = mean(hours.map((hour) => hour.cloud_cover || 0));
  const boundaryLayerHours = hours.filter((hour) => hour.boundary_layer_height != null);
  const avgBl = boundaryLayerHours.length ? mean(boundaryLayerHours.map((hour) => hour.boundary_layer_height || 0)) : null;
  const avgCape = mean(hours.map((hour) => hour.cape || 0));
  const bullets = [
    `Surface flow averages ${padDir(roundedDirection(avgSurfaceDir))} at ${Math.round(avgSurfaceSpeed)} kt through the race window.`,
    `Cloud cover averages ${Math.round(avgCloud)}%, so cloud impact is ${avgCloud > 55 ? "material" : "limited"}.`,
    avgBl == null ? `Boundary layer height is unavailable from ${BOUNDARY_LAYER_MODEL}; no non-GFS boundary layer substitute is used.` : `Boundary layer height from ${BOUNDARY_LAYER_MODEL} averages about ${Math.round(avgBl)} m; mixing potential is ${avgBl > 700 ? "good" : "shallow to moderate"}.`,
    ...thermalAndPressureDiagnostics(hours, areaMaps),
  ];
  if (gradientHours.length) {
    const avgGradDir = circularMean(gradientHours.map((hour) => hour.wind_direction_925hpa || 0));
    const avgGradSpeed = mean(gradientHours.map((hour) => hour.wind_speed_925hpa || 0));
    const gap = angularDifference(avgSurfaceDir, avgGradDir);
    bullets.splice(1, 0, `925 hPa gradient averages ${padDir(roundedDirection(avgGradDir))} at ${Math.round(avgGradSpeed)} kt; surface-gradient separation is about ${Math.round(gap)} degrees.`);
  }
  bullets.push(avgCape > 100 ? "CAPE is high enough to increase gust and cloud-line uncertainty." : "CAPE is low, so gusts should mostly come from mixing, terrain and pressure patches rather than deep convection.");
  return bullets;
}

function thermalAndPressureDiagnostics(hours, areaMaps) {
  const bullets = [];
  const temperatureHours = hours.filter((hour) => hour.temperature_2m != null);
  const sstHours = hours.filter((hour) => hour.sea_surface_temperature != null);
  const radiationHours = hours.filter((hour) => hour.shortwave_radiation != null);
  const pressureHours = hours.filter((hour) => hour.sea_level_pressure != null);
  if (temperatureHours.length && sstHours.length) {
    const avgAir = mean(temperatureHours.map((hour) => hour.temperature_2m || 0));
    const avgSst = mean(sstHours.map((hour) => hour.sea_surface_temperature || 0));
    const contrast = avgAir - avgSst;
    const contrastNote = contrast >= 3 ? "supports a thermally driven onshore component if the gradient allows it" : contrast <= -1 ? "favours stable marine air and weaker thermal mixing" : "is modest, so thermal forcing is not dominant by itself";
    bullets.push(`Air-SST contrast averages ${contrast >= 0 ? "+" : ""}${contrast.toFixed(1)} C (${avgAir.toFixed(1)} C air vs ${avgSst.toFixed(1)} C sea); ${contrastNote}.`);
  }
  if (hours.length >= 2) {
    const cloudStart = hours[0].cloud_cover || 0;
    const cloudEnd = hours[hours.length - 1].cloud_cover || 0;
    const cloudChange = cloudEnd - cloudStart;
    const radiation = radiationHours.length ? mean(radiationHours.map((hour) => hour.shortwave_radiation || 0)) : 0;
    const trend = cloudChange > 15 ? "increasing" : cloudChange < -15 ? "clearing" : "fairly steady";
    bullets.push(`Cloud trend is ${trend} (${Math.round(cloudStart)}% to ${Math.round(cloudEnd)}%) with mean shortwave radiation around ${Math.round(radiation)} W/m2.`);
  }
  if (pressureHours.length >= 2) {
    const pressureChange = (pressureHours[pressureHours.length - 1].sea_level_pressure || 0) - (pressureHours[0].sea_level_pressure || 0);
    const tendency = pressureChange > 0.7 ? "rising" : pressureChange < -0.7 ? "falling" : "near steady";
    bullets.push(`MSLP tendency is ${tendency}, changing ${pressureChange >= 0 ? "+" : ""}${pressureChange.toFixed(1)} hPa across the race window.`);
  }
  const spread = areaPressureSpreadChange(areaMaps);
  if (spread) {
    const [startLabel, startSpread, endLabel, endSpread] = spread;
    const change = endSpread - startSpread;
    const gradientNote = change > 0.2 ? "tightening" : change < -0.2 ? "relaxing" : "little changed";
    bullets.push(`Race-area pressure spread is ${gradientNote}: ${startSpread.toFixed(1)} hPa at ${startLabel} to ${endSpread.toFixed(1)} hPa at ${endLabel}.`);
  }
  const [score, reason] = seaBreezePotential(hours);
  bullets.push(`Sea-breeze potential score is ${score}/10: ${reason}`);
  return bullets;
}

function seaBreezePotential(hours) {
  const avgSpeed = mean(hours.map((hour) => hour.wind_speed_10m));
  const avgCloud = mean(hours.map((hour) => hour.cloud_cover || 0));
  const boundaryLayerHours = hours.filter((hour) => hour.boundary_layer_height != null);
  const avgBl = boundaryLayerHours.length ? mean(boundaryLayerHours.map((hour) => hour.boundary_layer_height || 0)) : null;
  const avgRadiation = mean(hours.map((hour) => hour.shortwave_radiation || 0));
  const thermalTurn = angularDifference(hours[0].wind_direction_10m, hours[hours.length - 1].wind_direction_10m);
  const temperatureHours = hours.filter((hour) => hour.temperature_2m != null && hour.sea_surface_temperature != null);
  const airSstContrast = temperatureHours.length ? mean(temperatureHours.map((hour) => (hour.temperature_2m || 0) - (hour.sea_surface_temperature || 0))) : 0;
  let score = 0;
  const reasons = [];
  if (airSstContrast >= 4) {
    score += 3;
    reasons.push("warm air over cooler sea");
  } else if (airSstContrast >= 2) {
    score += 2;
    reasons.push("some land-sea thermal contrast");
  } else if (airSstContrast >= 0.5) {
    score += 1;
    reasons.push("weak thermal contrast");
  }
  if (avgRadiation >= 550) {
    score += 3;
    reasons.push("strong solar input");
  } else if (avgRadiation >= 300) {
    score += 2;
    reasons.push("usable solar input");
  } else if (avgRadiation >= 150) {
    score += 1;
    reasons.push("limited solar input");
  }
  if (avgCloud <= 35) {
    score += 2;
    reasons.push("low cloud cover");
  } else if (avgCloud <= 60) {
    score += 1;
    reasons.push("partial cloud");
  }
  if (avgSpeed >= 4 && avgSpeed <= 12) {
    score += 1;
    reasons.push("gradient is light to moderate");
  } else if (avgSpeed > 16) {
    reasons.push("stronger gradient may suppress a separate sea breeze");
  }
  if (avgBl != null && avgBl >= 600) {
    score += 1;
    reasons.push("boundary layer can mix");
  }
  if (thermalTurn >= 20) {
    score += 1;
    reasons.push("forecast already shows a thermal-style direction turn");
  }
  return [Math.round(clamp(score, 0, 10)), `${reasons.length ? reasons.join(", ") : "weak thermal signal in the available fields"}.`];
}

function localEffects(raceArea) {
  return [
    `Race area: ${raceArea.name}, centered near ${raceArea.latitude.toFixed(3)}, ${raceArea.longitude.toFixed(3)}, radius about ${Number(raceArea.radius_nm).toFixed(1).replace(/\.0$/, "")} nm.`,
    "Local exposure varies with wind direction. The terrain and geography assessment in this section reports the available evidence and missing coverage.",
  ];
}

function summarizeModelRuns(modelRuns, unavailable, boundaryLayerResult) {
  const summaries = [...(unavailable || [])];
  if (boundaryLayerResult?.unavailable) {
    summaries.push(boundaryLayerResult.unavailable);
  } else if (boundaryLayerResult?.hours?.length) {
    summaries.push(`Boundary layer source: ${boundaryLayerResult.model} only.`);
  }
  modelRuns.forEach((run) => {
    const avgDir = circularMean(run.hours.map((hour) => hour.wind_direction_10m));
    const avgSpeed = mean(run.hours.map((hour) => hour.wind_speed_10m));
    summaries.push(`${run.name}: averages ${padDir(roundedDirection(avgDir))} at ${Math.round(avgSpeed)} kt.`);
  });
  if (modelRuns.length >= 2) {
    const avgDirs = modelRuns.map((run) => circularMean(run.hours.map((hour) => hour.wind_direction_10m)));
    const avgSpeeds = modelRuns.map((run) => mean(run.hours.map((hour) => hour.wind_speed_10m)));
    const dirSpread = Math.max(...avgDirs.slice(1).map((direction) => angularDifference(avgDirs[0], direction)));
    const speedSpread = Math.max(...avgSpeeds) - Math.min(...avgSpeeds);
    summaries.push(`Model spread: direction spread about ${Math.round(dirSpread)} degrees; speed spread about ${speedSpread.toFixed(1)} kt.`);
  }
  return summaries;
}

function marineSummary(hours) {
  const waveHours = hours.filter((hour) => hour.wave_height != null);
  if (!waveHours.length) {
    return null;
  }
  const avgWave = mean(waveHours.map((hour) => hour.wave_height || 0));
  const periodHours = waveHours.filter((hour) => hour.wave_period != null);
  const directionHours = waveHours.filter((hour) => hour.wave_direction != null);
  const avgPeriod = periodHours.length ? mean(periodHours.map((hour) => hour.wave_period || 0)) : 0;
  const avgDir = directionHours.length ? circularMean(directionHours.map((hour) => hour.wave_direction || 0)) : 0;
  return `Sea state: mean wave height around ${avgWave.toFixed(1)} m from ${padDir(roundedDirection(avgDir))}, period about ${Math.round(avgPeriod)} s.`;
}

function renderForecastHtml(forecast) {
  const issued = forecast.source_hours[0] ? forecast.source_hours[0].time_text.slice(0, 10) : forecast.forecast_date;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(forecast.venue.name)} Sailing Forecast</title>
  <style>${reportCss()}</style>
</head>
<body>
  <main class="page">
    <header>
      <div>
        <h1>${escapeHtml(forecast.event)}</h1>
        <p>${escapeHtml(forecast.venue.name)} - ${escapeHtml(capitalize(forecast.type_of_day))}</p>
      </div>
      <div class="meta">
        <div>Team: ${escapeHtml(forecast.team || "n/a")}</div>
        <div>Issue: ${escapeHtml(forecast.issue_time || issued)}</div>
        <div>Date: ${escapeHtml(forecast.forecast_date)}</div>
        <div>Race window: ${escapeHtml(forecast.race_window)}</div>
        <div>Race area: ${escapeHtml(forecast.race_area.name)}</div>
        <div>Primary model: ${escapeHtml(forecast.model_name)}</div>
        <div>Boundary layer: ${escapeHtml(forecast.boundary_layer_model || "unavailable")}</div>
        <div>Sounding: ${escapeHtml(forecast.profile_model)}</div>
        <div>Model baseline confidence: ${escapeHtml(forecast.confidence)}</div>
        <div>Source: Open-Meteo APIs direct from browser</div>
      </div>
    </header>
    <section class="brief">
      <div class="band">
        <h2>Model baseline brief</h2>
        <p>${escapeHtml(forecast.executive_summary)}</p>
      </div>
      <div class="panel">
        <h2>Key Numbers</h2>
        ${renderKeyFacts(forecast)}
      </div>
    </section>
    ${renderSynopticChartSection(forecast)}
    <section><h2>925 hPa Wind</h2>${render925Table(forecast)}</section>
    <section><h2>Hourly Sailing Wind</h2>${renderHourTable(forecast)}</section>
    <section class="panel forecast-map-section"><h2>Forecast Area Wind Maps</h2><p class="map-caption">Forecast area wind maps show Open-Meteo 10 m wind direction and speed at sampled grid points.</p>${renderForecastAreaMaps(forecast)}</section>
    <section class="grid-2">
      <div class="panel"><h2>Meteorology</h2>${renderList(forecast.meteorology)}</div>
      <div class="panel"><h2>Venue Effects</h2>${renderList(forecast.local_effects)}</div>
    </section>
    ${forecast.model_summaries.length ? `<section class="panel"><h2>Model Comparison</h2>${renderList(forecast.model_summaries)}</section>` : ""}
    ${renderProfileSection(forecast)}
    <footer>Generated for planning and race briefing. ${escapeHtml(forecast.marine_summary || "")}</footer>
  </main>
  <script>
    function downloadSounding() {
      const svg = document.querySelector('[data-profile-chart]:not([hidden]) svg');
      if (!svg) return;
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], {type:'image/svg+xml'}));
      const link = document.createElement('a'); link.href=url; link.download='skew-t.svg'; link.click();
      setTimeout(function(){URL.revokeObjectURL(url);}, 1000);
    }
    function selectSoundingProfile(value) {
      document.querySelectorAll("[data-profile-chart]").forEach(function (chart) {
        chart.hidden = chart.getAttribute("data-profile-chart") !== value;
      });
    }
  </script>
</body>
</html>`;
}

function reportCss() {
  return `
    :root { --ink:#172027; --muted:#5a6670; --line:#d8e0e5; --panel:#f6f8f9; --blue:#1e6a8d; --teal:#1d7b72; --red:#b84b42; }
    * { box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { margin:0; color:var(--ink); background:#eef3f5; font-family:Arial, Helvetica, sans-serif; line-height:1.35; }
    .page { max-width:1120px; margin:0 auto; padding:28px; background:white; min-height:100vh; }
    header { display:grid; grid-template-columns:1fr auto; gap:18px; border-bottom:3px solid var(--ink); padding-bottom:16px; margin-bottom:18px; }
    h1,h2,h3,p { margin-top:0; } h1 { font-size:30px; margin-bottom:6px; } h2 { font-size:17px; margin-bottom:10px; }
    .meta { display:grid; gap:4px; color:var(--muted); font-size:13px; text-align:right; }
    .brief,.grid-2,.wind-map-grid { display:grid; grid-template-columns:1fr 1fr; gap:18px; margin-bottom:18px; }
    .band,.panel { border:1px solid var(--line); border-radius:6px; padding:14px; background:var(--panel); margin-bottom:18px; }
    .band { border-left:6px solid var(--blue); background:white; }
    .facts { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; } .fact { border-left:4px solid var(--teal); padding-left:10px; }
    .fact b { display:block; font-size:20px; } .fact span { color:var(--muted); font-size:12px; }
    table { width:100%; border-collapse:collapse; font-size:13px; margin-bottom:18px; } th { text-align:left; background:var(--ink); color:white; padding:7px 8px; }
    td { border-bottom:1px solid var(--line); padding:7px 8px; vertical-align:top; } td.num { font-variant-numeric:tabular-nums; white-space:nowrap; }
    ul { padding-left:18px; margin:0; } li { margin-bottom:7px; }
    .tile-map { position:relative; width:100%; max-width:520px; aspect-ratio:1; margin:0 auto; overflow:hidden; background:#d8e0e5; border:2px solid var(--ink); border-radius:4px; }
    .tile-map img { position:absolute; width:33.3334%; height:33.3334%; object-fit:cover; }
    .wind-overlay { position:absolute; inset:0; z-index:5; width:100%; height:100%; background:transparent; pointer-events:none; }
    .map-caption, footer { color:var(--muted); font-size:12px; }
    .synoptic-image { width:100%; max-height:520px; object-fit:contain; border:1px solid var(--line); background:white; }
    .profile-control { display:inline-flex; align-items:center; gap:8px; margin-bottom:10px; color:var(--muted); font-size:13px; }
    .profile-control select { min-width:190px; padding:5px 7px; border:1px solid var(--line); border-radius:4px; background:white; color:var(--ink); }
    .legend { display:flex; flex-wrap:wrap; gap:14px; color:var(--muted); font-size:12px; margin-top:6px; }
    .swatch { display:inline-block; width:18px; height:3px; margin-right:5px; vertical-align:middle; }
    .speed-cell { font-weight:700; }
    @media print {
      @page { size:A4; margin:6mm; }
      html, body { width:210mm; background:white; }
      body { font-size:8.5px; line-height:1.08; }
      .page { max-width:none; padding:0; min-height:auto; zoom:0.94; }
      header { gap:1pt; padding-bottom:1pt; margin-bottom:1pt; border-bottom-width:1px; break-inside:avoid; page-break-inside:avoid; }
      h1 { font-size:16px; margin-bottom:1pt; }
      h2 { font-size:10px; margin-bottom:1pt; }
      h3 { font-size:8.5px; margin-bottom:1pt; }
      p { margin-bottom:1pt; }
      .meta { font-size:7px; gap:1pt; }
      .brief,.grid-2 { gap:3pt; margin-bottom:3pt; break-inside:avoid; page-break-inside:avoid; }
      .wind-map-grid { gap:3pt; margin-bottom:3pt; break-inside:auto; page-break-inside:auto; }
      .band,.panel { padding:4pt; margin-bottom:3pt; border-radius:3px; break-inside:avoid; page-break-inside:avoid; }
      .band { border-left-width:3px; }
      .facts { gap:3pt; }
      .fact { border-left-width:2px; padding-left:3pt; }
      .fact b { font-size:11px; }
      .fact span { font-size:6.5px; }
      section, .wind-map, .profile-section, .chart { break-inside:avoid; page-break-inside:avoid; }
      .forecast-map-section { break-inside:auto; page-break-inside:auto; }
      .forecast-map-section .wind-map-grid { break-inside:auto; page-break-inside:auto; }
      .forecast-map-section .wind-map { break-inside:avoid; page-break-inside:avoid; }
      table { font-size:6.8px; margin-bottom:3pt; break-inside:avoid; page-break-inside:avoid; }
      thead { display:table-header-group; }
      tr, th, td { break-inside:avoid; page-break-inside:avoid; }
      th, td { padding:1.5pt 2pt; }
      ul { padding-left:9pt; }
      li { margin-bottom:1pt; }
      img, svg, .tile-map, .synoptic-image { break-inside:avoid; page-break-inside:avoid; }
      .tile-map { max-width:64mm; border-width:1px; }
      .wind-overlay { max-height:64mm; }
      .synoptic-image { max-height:78mm; }
      .profile-section svg { max-height:130mm; }
      .profile-section button { display:none; }
      .profile-control { margin-bottom:2pt; font-size:7px; }
      .profile-control select { padding:1pt 2pt; min-width:38mm; }
      .legend { gap:4pt; font-size:6.8px; margin-top:1pt; }
      .map-caption, footer { font-size:6.8px; margin-top:1pt; }
      footer { padding-top:2pt; break-inside:avoid; page-break-inside:avoid; }
    }
    @media screen and (max-width:800px) { .page{padding:18px} header,.brief,.grid-2,.wind-map-grid{grid-template-columns:1fr}.meta{text-align:left}.facts{grid-template-columns:1fr} }
  `;
}

function renderKeyFacts(forecast) {
  const speeds = forecast.hours.map((hour) => hour.tws_mean);
  const gusts = forecast.hours.map((hour) => hour.gust);
  const directions = forecast.hours.map((hour) => hour.twd_mean);
  const shift = directions.length >= 2 ? angularDifference(directions[0], directions[directions.length - 1]) : 0;
  return `<div class="facts">
    <div class="fact"><b>${Math.min(...speeds)}-${Math.max(...speeds)} kt</b><span>Mean wind range</span></div>
    <div class="fact"><b>${Math.max(...gusts)} kt</b><span>Peak forecast gust</span></div>
    <div class="fact"><b>${Math.round(shift)} deg</b><span>Net direction change</span></div>
  </div>`;
}

function renderSynopticChartSection(forecast) {
  const rawUrl = String(forecast.synoptic_chart_url || "").trim();
  if (!rawUrl) {
    return "";
  }
  if(rawUrl.toLowerCase()==='auto')return globalThis.Synoptic.report({date:forecast.forecast_date,days:forecast.forecast_days,hour:forecast.start_hour,timezone:forecast.source_hours?.[0]?.grid_timezone||forecast.venue?.timezone});
  const imageUrl = embeddableImageUrl(rawUrl);
  const linkUrl = externalLinkUrl(rawUrl);
  if (imageUrl) {
    const url = escapeHtml(imageUrl);
    const link = linkUrl ? `<a href="${escapeHtml(linkUrl)}" target="_blank" rel="noreferrer">Open synoptic chart source</a>` : "Synoptic chart source";
    return `<section class="panel"><h2>Synoptic Chart</h2><img class="synoptic-image" src="${url}" alt="Synoptic surface pressure chart" referrerpolicy="no-referrer"><p class="map-caption">${link}</p></section>`;
  }
  if (linkUrl) {
    return `<section class="panel"><h2>Synoptic Chart</h2><p class="map-caption"><a href="${escapeHtml(linkUrl)}" target="_blank" rel="noreferrer">Open synoptic chart source</a></p></section>`;
  }
  return "";
}

function embeddableImageUrl(value) {
  const url = String(value || "").trim();
  if (/^data:image\//i.test(url)) {
    return url;
  }
  return /^https?:\/\//i.test(url) ? url : "";
}

function externalLinkUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

function render925Table(forecast) {
  const targetHours = [11, 13, 15, 17];
  const header = targetHours.map((hour) => `<th>${String(hour).padStart(2, "0")}:00 local</th>`).join("");
  const directions = targetHours.map((hour) => {
    const source = closestSourceHour(forecast.source_hours, hour);
    return `<td class="num">${source && source.wind_direction_925hpa != null ? padDir(Math.round(source.wind_direction_925hpa)) : "n/a"}</td>`;
  }).join("");
  const speeds = targetHours.map((hour) => {
    const source = closestSourceHour(forecast.source_hours, hour);
    return speedCell(source ? source.wind_speed_925hpa : null);
  }).join("");
  return `<table><thead><tr><th>Time</th>${header}</tr></thead><tbody><tr><th>925 hPa TWD</th>${directions}</tr><tr><th>925 hPa TWS</th>${speeds}</tr></tbody></table>`;
}

function renderHourTable(forecast) {
  const rows = forecast.hours.map((hour) => `<tr>
    <td class="num">${escapeHtml(hour.time_label)}</td>
    <td class="num">${padDir(hour.twd_mean)}</td>
    <td class="num">${padDir(hour.twd_min)}-${padDir(hour.twd_max)}</td>
    ${speedCell(hour.tws_mean)}
    <td class="num">${hour.tws_min}-${hour.tws_max} kt</td>
    ${speedCell(hour.gust)}
    <td>${escapeHtml(hour.phase)}</td>
    <td>${escapeHtml(hour.note)}</td>
  </tr>`).join("");
  return `<table><thead><tr><th>Time</th><th>TWD</th><th>TWD range</th><th>TWS</th><th>TWS range</th><th>Gust</th><th>Phase</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderForecastAreaMaps(forecast) {
  if (!forecast.area_maps.length) {
    return "<p>No area grid data available for this report.</p>";
  }
  return `<div class="wind-map-grid">${forecast.area_maps.map((areaMap) => `<div class="wind-map"><h3>${escapeHtml(areaMap.time_label)} 10 m Wind Map</h3>${renderWeatherAreaMap(forecast, areaMap)}</div>`).join("")}</div>`;
}

function renderProfileSection(forecast) {
  const profiles = (forecast.profiles || []).filter((profile) => profile.levels && profile.levels.length);
  if (!profiles.length) {
    const error = forecast.profiles && forecast.profiles[0] && forecast.profiles[0].error;
    return `<section class="panel profile-section"><h2>Skew-T / Log-P</h2><p class="map-caption">${escapeHtml(forecast.profile_model)} pressure-level profile unavailable (UKV has about a two-day range; Global or Seamless supports longer forecasts)${error ? `: ${escapeHtml(error)}` : "."}</p></section>`;
  }
  const selectedKey = profiles.find((profile) => profile.key.includes("13:00"))?.key || profiles[0].key;
  const options = profiles
    .map((profile) => `<option value="${escapeHtml(profile.key)}" ${profile.key === selectedKey ? "selected" : ""}>${escapeHtml(profile.time_label)}</option>`)
    .join("");
  const charts = profiles
    .map((profile) => `<div data-profile-chart="${escapeHtml(profile.key)}" ${profile.key === selectedKey ? "" : "hidden"}>${profileChart(profile)}<h3>What this sounding means</h3>${renderList(globalThis.ForecastStory?.explainProfile(profile) || globalThis.Sounding.notes(profile))}<details><summary>Cloud-base and stability calculations</summary>${renderList(globalThis.Sounding.notes(profile))}${renderRichardsonTable(profile)}</details></div>`)
    .join("");
  return `<section class="panel profile-section">
    <h2>Skew-T / Log-P</h2>
    <label class="profile-control">Time <select onchange="selectSoundingProfile(this.value)">${options}</select></label> <button type="button" onclick="downloadSounding()">Download Skew-T SVG</button>
    ${forecast.profile_model.startsWith("ukmo_") ? '<p class="map-caption">UK Met Office via Open-Meteo. UKMO data and derived products: <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. UKV covers UK/Ireland for about two days; Seamless combines UKV and Global and may change source with forecast lead time.</p>' : ""}
    <details><summary>Compare cloud-base and moisture numbers through the day</summary>${renderSoundingEvolution(profiles)}</details>
    ${charts}
    <div class="legend">
      <span><span class="swatch" style="background:#b84b42"></span>Temperature</span>
      <span><span class="swatch" style="background:#1e6a8d"></span>Dew point from RH</span>
      <span><span class="swatch" style="background:#172027"></span>Wind by pressure level</span>
      <span><span class="swatch" style="background:#8751a1"></span>Lifted parcel (dashed)</span>
      <span><span class="swatch" style="background:#dfc3b3"></span>Dry adiabats</span>
      <span><span class="swatch" style="background:#bdd8c3"></span>Moist adiabats</span>
      <span><span class="swatch" style="background:#b6bb8d"></span>Mixing ratios (dotted)</span>
    </div>
    <p class="map-caption">${escapeHtml(forecast.profile_model)} model sounding near ${(forecast.race_area || forecast.venue).latitude.toFixed(4)}, ${(forecast.race_area || forecast.venue).longitude.toFixed(4)}. Pressure decreases logarithmically upward; isotherms slope right. Surface values anchor the parcel when available; otherwise it starts at the lowest valid model level. LCL height is approximate above that origin. TCON/CCL are estimates from the sampled profile.</p>
  </section>`;
}

function profileChart(profile) {
  return globalThis.Sounding.chart(profile, (x,y,direction,speed) => renderWindBarbSvgPath(
    x, y, {wind_speed_10m:speed, wind_direction_10m:direction}, "#172027",
    {backgroundWidth:2, foregroundWidth:1.1}), escapeHtml);
}

function renderRichardsonTable(profile) {
  const layers = globalThis.Sounding.diagnostics(profile).ri_layers;
  if (!layers.length) return '<p class="map-caption">Richardson estimates unavailable: adjacent pressure levels need temperature, humidity, height and vector winds with non-zero shear. Surface 2 m temperature and 10 m wind are excluded.</p>';
  return `<h3>Resolved layer Richardson estimates</h3><table><thead><tr><th>Layer above parcel origin (m)</th><th>Ri</th></tr></thead><tbody>${layers.map(l=>`<tr><td>${l.lower_m.toFixed(0)}-${l.upper_m.toFixed(0)}</td><td>${l.ri.toFixed(2)}</td></tr>`).join('')}</tbody></table><p class="map-caption">Finite differences across model pressure levels below 2 km, not gradient Ri at 10/50/100 m. Humidity enters virtual potential temperature; wind differences use vector components. Small shear and sparse layers make these estimates sensitive.</p>`;
}

function renderSoundingEvolution(profiles) {
  const selected=profiles.filter(p=>[9,12,15,17].includes(Number(p.key.slice(11,13))));
  if(!selected.length)return '';
  const fmt=v=>v==null?'Unavailable':Number(v).toFixed(0);
  const rows=selected.map(p=>{
    const d=globalThis.Sounding.diagnostics(p), lifted=globalThis.Sounding.parcel(p.levels);
    return `<tr><td>${escapeHtml(p.time_label)}</td><td>${lifted?lifted.base.temperature_c.toFixed(1):'Unavailable'}</td><td>${fmt(d.tcon_c)}</td><td>${fmt(d.ccl_agl)}</td><td>${fmt(lifted?.lcl_agl)}</td><td>${fmt(d.upper_rh)}</td><td>${d.marine_delta==null?'Unavailable':d.marine_delta.toFixed(1)}</td></tr>`;
  }).join('');
  return `<h3>Sounding evolution</h3><table><thead><tr><th>Local time</th><th>Origin T (C)</th><th>TCON (C)</th><th>CCL (m)</th><th>LCL (m, approx)</th><th>500-300 hPa RH (%)</th><th>Air-water (C)</th></tr></thead><tbody>${rows}</tbody></table><p class="map-caption">Condensation heights are above the parcel origin. Missing values are not filled. Air-water uses model sea temperature, which may not represent shallow harbour water. Changes in CCL or upper RH alone do not establish a gust trend, frontal passage or reduced rainfall. Seamless may blend different UKMO models over time.</p>`;
}

function renderWeatherAreaMap(forecast, areaMap) {
  const points = areaMap.points || [];
  if (!points.length) {
    return "<p>No area grid data available for this map.</p>";
  }
  const width = 520;
  const height = 520;
  const zoom = 13;
  const viewportTileSpan = 4.5;
  const centerLat = forecast.race_area.latitude;
  const centerLon = forecast.race_area.longitude;
  const [centerX, centerY] = latLonToTile(centerLat, centerLon, zoom);
  const baseX = centerX - viewportTileSpan / 2;
  const baseY = centerY - viewportTileSpan / 2;
  const speeds = points.map((point) => point.wind_speed_10m);
  const minSpeed = Math.min(...speeds);
  const maxSpeed = Math.max(...speeds);
  const position = (latitude, longitude) => {
    const [tileX, tileY] = latLonToTile(latitude, longitude, zoom);
    return [((tileX - baseX) / viewportTileSpan) * width, ((tileY - baseY) / viewportTileSpan) * height];
  };
  const elements = [
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" fill="none" stroke="#172027" stroke-width="2"></rect>`,
    `<text x="16" y="${height - 15}" font-size="10" fill="#5a6670">TWS ${minSpeed.toFixed(0)}-${maxSpeed.toFixed(0)} kt</text>`,
  ];
  const stride = windLabelStride(points.length);
  points.forEach((point, index) => {
    const [x, y] = position(point.latitude, point.longitude);
    const color = windSpeedColor(point.wind_speed_10m);
    elements.push(renderWindBarbSvgPath(x, y, point, color));
    if (index % stride === 0) {
      elements.push(`<text x="${x.toFixed(1)}" y="${(y + 20).toFixed(1)}" text-anchor="middle" font-size="8" fill="#172027">${Math.round(point.wind_speed_10m)}</text>`);
    }
  });
  const [cx, cy] = position(forecast.race_area.latitude, forecast.race_area.longitude);
  const metersPerPixel = 156543.03392 * Math.cos(centerLat * Math.PI / 180) / (2 ** zoom);
  const radius = ((forecast.race_area.radius_nm * 1852) / metersPerPixel / (256 * viewportTileSpan)) * width;
  elements.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(1)}" fill="#1e6a8d" fill-opacity="0.12" stroke="#1e6a8d" stroke-width="2"></circle>`);
  elements.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="#b84b42" stroke="#ffffff" stroke-width="2"></circle>`);
  const images = [];
  const tileSizePercent = 100 / viewportTileSpan;
  for (let y = Math.floor(baseY); y < Math.ceil(baseY + viewportTileSpan); y += 1) {
    for (let x = Math.floor(baseX); x < Math.ceil(baseX + viewportTileSpan); x += 1) {
      const left = ((x - baseX) / viewportTileSpan) * 100;
      const top = ((y - baseY) / viewportTileSpan) * 100;
      const tileStyle = `left:${left.toFixed(4)}%; top:${top.toFixed(4)}%; width:${tileSizePercent.toFixed(4)}%; height:${tileSizePercent.toFixed(4)}%;`;
      images.push(`<img src="https://tile.openstreetmap.org/${zoom}/${x}/${y}.png" alt="" style="${tileStyle}">`);
      images.push(`<img src="https://tiles.openseamap.org/seamark/${zoom}/${x}/${y}.png" alt="" style="${tileStyle}">`);
    }
  }
  return `<div class="tile-map">${images.join("")}<svg class="wind-overlay" viewBox="0 0 ${width} ${height}" role="img" aria-label="Forecast area weather map">${elements.join("")}</svg></div>`;
}

function renderWindBarbSvgPath(x, y, point, color, options = {}) {
  const backgroundWidth = options.backgroundWidth ?? 4;
  const foregroundWidth = options.foregroundWidth ?? 2.2;
  const staffLength = 19;
  const radians = (Number(point.wind_direction_10m) || 0) * Math.PI / 180;
  const ux = Math.sin(radians);
  const uy = -Math.cos(radians);
  const x2 = x + ux * staffLength;
  const y2 = y + uy * staffLength;
  const barbAngle = radians + 120 * Math.PI / 180;
  const bx = Math.sin(barbAngle);
  const by = -Math.cos(barbAngle);
  const speed = Math.max(0, Number(point.wind_speed_10m) || 0);
  const fullBarbs = Math.floor(speed / 10);
  const halfBarb = speed % 10 >= 5;
  const marks = [];
  let offset = 1.5;
  for (let index = 0; index < Math.min(fullBarbs, 4); index += 1) {
    const sx = x2 - ux * offset;
    const sy = y2 - uy * offset;
    const ex = sx + bx * 9;
    const ey = sy + by * 9;
    marks.push(`M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`);
    offset += 4.3;
  }
  if (halfBarb && marks.length < 5) {
    const sx = x2 - ux * offset;
    const sy = y2 - uy * offset;
    const ex = sx + bx * 5;
    const ey = sy + by * 5;
    marks.push(`M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`);
  }
  const path = `M${x.toFixed(1)},${y.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} ${marks.join(" ")}`;
  return `<path d="${path}" stroke="#172027" stroke-width="${backgroundWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"></path><path d="${path}" stroke="${color}" stroke-width="${foregroundWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round"></path>`;
}

function renderList(items) {
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function speedCell(speed) {
  if (speed == null) {
    return '<td class="num">n/a</td>';
  }
  const background = windSpeedColor(Number(speed));
  const color = Number(speed) >= 10 && Number(speed) < 20 ? "#172027" : "#ffffff";
  return `<td class="num speed-cell" style="background-color:${background}; color:${color};">${Math.round(speed)} kt</td>`;
}

function renderWindMapTimeOptions() {
  windMapTime.innerHTML = "";
  if (!state.windMaps.length) {
    windMapTime.disabled = true;
    windMapTime.innerHTML = "<option>No forecast</option>";
    return;
  }
  windMapTime.disabled = false;
  windMapTime.innerHTML = state.windMaps.map((windMap) => `<option value="${escapeHtml(windMap.key || String(windMap.hour))}">${escapeHtml(windMap.time_label)}</option>`).join("");
  const preferred = state.windMaps.find((windMap) => Number(windMap.hour) === 13) || state.windMaps[0];
  windMapTime.value = preferred.key || String(preferred.hour);
}

function renderWindMapOverlay() {
  if (state.windLayer) {
    state.windLayer.remove();
    state.windLayer = null;
  }
  if (!state.windMaps.length || windMapTime.disabled) {
    return;
  }
  const selectedKey = windMapTime.value;
  const windMap = state.windMaps.find((item) => (item.key || String(item.hour)) === selectedKey) || state.windMaps[0];
  if (!windMap || !windMap.points || !windMap.points.length) {
    return;
  }
  state.windLayer = L.layerGroup().addTo(map);
  if (mapModeSelect.value === "streamlines") {
    renderStreamlineOverlay(windMap.points, state.windLayer);
  } else {
    renderBarbOverlay(windMap.points, state.windLayer);
  }
}

function renderBarbOverlay(points, layer) {
  points.forEach((point, index) => {
    const marker = L.marker([point.latitude, point.longitude], {
      interactive: true,
      icon: L.divIcon({
        className: "selector-wind-barb",
        html: windBarbHtml(point, index, points),
        iconSize: [52, 52],
        iconAnchor: [26, 26],
      }),
    }).addTo(layer);
    marker.bindPopup(windPointPopup(point));
  });
}

function windBarbHtml(point, index, points) {
  const stride = windLabelStride(points.length);
  const label = index % stride === 0 ? `<span class="wind-speed-label">${Math.round(point.wind_speed_10m)}</span>` : "";
  return `${windBarbSvg(point)}${label}`;
}

function windLabelStride(pointCount) {
  if (pointCount <= 81) return 2;
  if (pointCount <= 225) return 3;
  return 4;
}

function windBarbSvg(point) {
  const color = windSpeedColor(point.wind_speed_10m);
  return `<svg class="selector-wind-barb-svg" viewBox="0 0 52 52" aria-hidden="true">${renderWindBarbSvgPath(26, 26, point, color)}</svg>`;
}

function renderStreamlineOverlay(points, layer) {
  const seeds = points.filter((_, index) => index % 2 === 0);
  seeds.forEach((seed) => {
    const line = buildStreamline(seed, points);
    if (line.length < 2) return;
    const color = windSpeedColor(seed.wind_speed_10m);
    L.polyline(line, { color, weight: 3, opacity: 0.85, lineCap: "round", lineJoin: "round" }).addTo(layer);
    L.circleMarker(line[line.length - 1], { radius: 3, color, fillColor: color, fillOpacity: 0.9, weight: 1 }).bindPopup(windPointPopup(seed)).addTo(layer);
  });
}

function buildStreamline(seed, points) {
  const latitudes = points.map((point) => Number(point.latitude));
  const longitudes = points.map((point) => Number(point.longitude));
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  const minLon = Math.min(...longitudes);
  const maxLon = Math.max(...longitudes);
  const step = Math.min(maxLat - minLat || 0.01, maxLon - minLon || 0.01) / 2.4;
  const line = [[Number(seed.latitude), Number(seed.longitude)]];
  let latitude = Number(seed.latitude);
  let longitude = Number(seed.longitude);
  for (let index = 0; index < 8; index += 1) {
    const nearest = nearestWindPoint(latitude, longitude, points);
    const direction = ((Number(nearest.wind_direction_10m) || 0) + 180) % 360;
    const radians = direction * Math.PI / 180;
    latitude += Math.cos(radians) * step;
    longitude += Math.sin(radians) * step / Math.max(0.2, Math.cos(latitude * Math.PI / 180));
    if (latitude < minLat || latitude > maxLat || longitude < minLon || longitude > maxLon) break;
    line.push([latitude, longitude]);
  }
  return line;
}

function nearestWindPoint(latitude, longitude, points) {
  return points.reduce((best, point) => {
    const bestDistance = (best.latitude - latitude) ** 2 + (best.longitude - longitude) ** 2;
    const distance = (point.latitude - latitude) ** 2 + (point.longitude - longitude) ** 2;
    return distance < bestDistance ? point : best;
  }, points[0]);
}

function windPointPopup(point) {
  const pressure = point.sea_level_pressure == null ? "n/a" : `${Math.round(point.sea_level_pressure)} hPa`;
  const cloud = point.cloud_cover == null ? "n/a" : `${Math.round(point.cloud_cover)}%`;
  return `<strong>Open-Meteo 10 m wind grid point</strong><br>TWD ${Math.round(point.wind_direction_10m)} | TWS ${Math.round(point.wind_speed_10m)} kt<br>Gust ${Math.round(point.wind_gust_10m)} kt | Cloud ${cloud}<br>Pressure ${pressure}`;
}

function windSpeedColor(speed) {
  const value = Number(speed) || 0;
  if (value >= 30) return "rgb(112,48,160)";
  if (value >= 25) return "rgb(192,0,0)";
  if (value >= 20) return "rgb(255,0,0)";
  if (value >= 15) return "rgb(255,192,0)";
  if (value >= 10) return "rgb(255,255,0)";
  if (value >= 5) return "rgb(0,176,80)";
  if (value >= 0.1) return "rgb(0,112,192)";
  return "#5a6670";
}

function gridPoints(raceArea, gridSize) {
  const half = Math.max(1, Math.floor(gridSize / 2));
  const latStep = (raceArea.radius_nm * 1.852) / 111 / half;
  const lonStep = latStep / Math.max(0.2, Math.abs(Math.cos(raceArea.latitude * Math.PI / 180)));
  const points = [];
  for (let y = -half; y <= half; y += 1) {
    for (let x = -half; x <= half; x += 1) {
      points.push([raceArea.latitude + y * latStep, raceArea.longitude + x * lonStep]);
    }
  }
  return points;
}

function areaPressureSpreadChange(areaMaps) {
  const spreads = areaMaps
    .map((areaMap) => {
      const pressures = areaMap.points.map((point) => point.sea_level_pressure).filter((value) => value != null);
      return pressures.length >= 2 ? [areaMap.time_label, Math.max(...pressures) - Math.min(...pressures)] : null;
    })
    .filter(Boolean);
  if (spreads.length < 2) {
    return null;
  }
  return [spreads[0][0], spreads[0][1], spreads[spreads.length - 1][0], spreads[spreads.length - 1][1]];
}

function closestSourceHour(hours, targetHour) {
  return hours.reduce((best, hour) => {
    if (!best) return hour;
    return Math.abs(hour.time.getHours() - targetHour) < Math.abs(best.time.getHours() - targetHour) ? hour : best;
  }, null);
}

function closestHourIndex(times, targetHour) {
  let bestIndex = 0;
  let bestDelta = 24;
  times.forEach((timeText, index) => {
    const hour = new Date(timeText).getHours();
    const delta = Math.abs(hour - targetHour);
    if (delta < bestDelta) {
      bestIndex = index;
      bestDelta = delta;
    }
  });
  return bestIndex;
}

function closestDateHourIndex(times, targetDate, targetHour) {
  let bestIndex = 0;
  let bestDelta = Number.POSITIVE_INFINITY;
  times.forEach((timeText, index) => {
    const datePart = String(timeText).slice(0, 10);
    const hour = Number(String(timeText).slice(11, 13));
    const dayPenalty = datePart === targetDate ? 0 : 2400;
    const delta = dayPenalty + Math.abs(hour - targetHour);
    if (delta < bestDelta) {
      bestIndex = index;
      bestDelta = delta;
    }
  });
  return bestIndex;
}

function valueAt(hourly, key, index) {
  const values = hourly ? hourly[key] : null;
  if (!values) return null;
  return values[index] == null ? null : values[index];
}

function marineValueAt(marine, index, key) {
  if (!marine || index == null) return null;
  return valueAt(marine, key, index);
}

function forecastEndDate(forecastDate, forecastDays) {
  const [year, month, day] = forecastDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + Math.max(1, Math.min(5, Number(forecastDays) || 1)) - 1);
  return date.toISOString().slice(0, 10);
}

function profileTimeLabel(timeText) {
  const date = String(timeText).slice(0, 10);
  const hour = String(timeText).slice(11, 13);
  return `${date} ${hour}:00 local`;
}

function dewPointC(temperatureC, relativeHumidityPct) {
  const humidity = Math.max(1, Math.min(100, Number(relativeHumidityPct) || 1));
  const gamma = Math.log(humidity / 100) + (17.625 * temperatureC) / (243.04 + temperatureC);
  return (243.04 * gamma) / (17.625 - gamma);
}

function convectiveTemperature(profile) {
  const levels = (profile.levels || [])
    .filter((level) => level.pressure_hpa && level.temperature_c != null && level.relative_humidity_pct != null)
    .sort((a, b) => b.pressure_hpa - a.pressure_hpa);
  if (levels.length < 2) {
    return null;
  }
  const surface = levels[0];
  const surfaceDewPoint = dewPointC(surface.temperature_c, surface.relative_humidity_pct);
  const surfaceMixingRatio = mixingRatioFromDewPoint(surfaceDewPoint, surface.pressure_hpa);
  const points = levels.map((level) => {
    const saturationTemp = saturationTemperatureForMixingRatio(surfaceMixingRatio, level.pressure_hpa);
    return {
      pressure_hpa: level.pressure_hpa,
      environmental_temp_c: level.temperature_c,
      geopotential_height_m: level.geopotential_height_m,
      saturation_temp_c: saturationTemp,
      difference_c: level.temperature_c - saturationTemp,
    };
  });
  let ccl = null;
  for (let index = 0; index < points.length - 1; index += 1) {
    const lower = points[index];
    const upper = points[index + 1];
    if (lower.difference_c === 0) {
      ccl = lower;
      break;
    }
    if ((lower.difference_c > 0 && upper.difference_c <= 0) || (lower.difference_c < 0 && upper.difference_c >= 0)) {
      const fraction = Math.abs(lower.difference_c) / (Math.abs(lower.difference_c) + Math.abs(upper.difference_c));
      const pressure = lower.pressure_hpa + (upper.pressure_hpa - lower.pressure_hpa) * fraction;
      const temperature = lower.environmental_temp_c + (upper.environmental_temp_c - lower.environmental_temp_c) * fraction;
      const height = interpolateNullable(lower.geopotential_height_m, upper.geopotential_height_m, fraction);
      ccl = { pressure_hpa: pressure, environmental_temp_c: temperature, geopotential_height_m: height };
      break;
    }
  }
  if (!ccl) {
    return null;
  }
  const kappa = 0.2854;
  const tconK = (ccl.environmental_temp_c + 273.15) * ((surface.pressure_hpa / ccl.pressure_hpa) ** kappa);
  return {
    temperature_c: tconK - 273.15,
    ccl_pressure_hpa: ccl.pressure_hpa,
    ccl_height_m: ccl.geopotential_height_m,
    lcl_height_m: lclHeightM(surface.temperature_c, surfaceDewPoint, surface.geopotential_height_m),
    surface_pressure_hpa: surface.pressure_hpa,
    surface_dew_point_c: surfaceDewPoint,
  };
}

function interpolateNullable(lowerValue, upperValue, fraction) {
  if (lowerValue == null || upperValue == null) {
    return null;
  }
  return lowerValue + (upperValue - lowerValue) * fraction;
}

function lclHeightM(surfaceTemperatureC, surfaceDewPointC, surfaceHeightM) {
  if (surfaceTemperatureC == null || surfaceDewPointC == null) {
    return null;
  }
  const aboveSurface = Math.max(0, 125 * (surfaceTemperatureC - surfaceDewPointC));
  return aboveSurface + (Number(surfaceHeightM) || 0);
}

function mixingRatioFromDewPoint(dewPoint, pressureHpa) {
  const epsilon = 0.622;
  const vaporPressure = saturationVaporPressureHpa(dewPoint);
  return epsilon * vaporPressure / Math.max(0.1, pressureHpa - vaporPressure);
}

function saturationVaporPressureHpa(temperatureC) {
  return 6.112 * Math.exp((17.67 * temperatureC) / (temperatureC + 243.5));
}

function saturationTemperatureForMixingRatio(mixingRatio, pressureHpa) {
  let low = -80;
  let high = 50;
  for (let index = 0; index < 40; index += 1) {
    const mid = (low + high) / 2;
    const saturationMixingRatio = mixingRatioFromDewPoint(mid, pressureHpa);
    if (saturationMixingRatio > mixingRatio) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return (low + high) / 2;
}

function areaMapTargets(forecastDate, forecastDays, targetHours) {
  const days = Math.max(1, Math.min(5, Number(forecastDays) || 1));
  const targets = [];
  for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
    const date = addCalendarDays(forecastDate, dayIndex);
    targetHours.forEach((hour) => {
      targets.push({
        key: `${date}-${String(hour).padStart(2, "0")}`,
        date,
        hour,
        time_label: days > 1 ? `${date} ${String(hour).padStart(2, "0")}:00 local` : `${String(hour).padStart(2, "0")}:00 local`,
      });
    });
  }
  return targets;
}

function addCalendarDays(forecastDate, dayOffset) {
  const [year, month, day] = forecastDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return date.toISOString().slice(0, 10);
}

function normalizeAreaGridSize(value) {
  if (!value || value === "auto") {
    return proportionalAreaGridSize(Number(raceRadius.value || 2));
  }
  const gridSize = Number(value);
  return Number.isInteger(gridSize) && gridSize >= 3 && gridSize <= MAX_AREA_GRID_SIZE && gridSize % 2 === 1
    ? gridSize
    : proportionalAreaGridSize(Number(raceRadius.value || 2));
}

function proportionalAreaGridSize(radiusNm) {
  if (!Number.isFinite(radiusNm) || radiusNm <= 0) {
    return DEFAULT_AREA_GRID_SIZE;
  }
  const scaled = Math.round(DEFAULT_AREA_GRID_SIZE * (radiusNm / BASE_AREA_GRID_RADIUS_NM));
  const oddSize = scaled % 2 === 1 ? scaled : scaled + 1;
  return Math.max(3, Math.min(MAX_AREA_GRID_SIZE, oddSize));
}

function normalizeForecastDays(value) {
  const days = Number(value || 1);
  return [1, 2, 3, 4, 5].includes(days) ? days : 1;
}

function chunked(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function latLonToTile(latitude, longitude, zoom) {
  const latRad = Math.max(-85.0511, Math.min(85.0511, latitude)) * Math.PI / 180;
  const n = 2 ** zoom;
  const x = (longitude + 180) / 360 * n;
  const y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
  return [x, y];
}

function circularMean(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  if (!valid.length) return 0;
  const sin = mean(valid.map((value) => Math.sin(value * Math.PI / 180)));
  const cos = mean(valid.map((value) => Math.cos(value * Math.PI / 180)));
  return (Math.atan2(sin, cos) * 180 / Math.PI + 360) % 360;
}

function angularDifference(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function roundedDirection(value, nearest = 1) {
  return (Math.round(value / nearest) * nearest + 360) % 360;
}

function directionTrend(start, end) {
  const diff = ((end - start + 540) % 360) - 180;
  if (diff > 10) return `veering right by ${Math.round(diff)} degrees`;
  if (diff < -10) return `backing left by ${Math.round(Math.abs(diff))} degrees`;
  return "mostly oscillatory with little net trend";
}

function mean(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  if (!valid.length) return 0;
  return valid.reduce((total, value) => total + value, 0) / valid.length;
}

function pstdev(values) {
  const avg = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - avg) ** 2)));
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function padDir(value) {
  return String(Math.round(value)).padStart(3, "0");
}

function capitalize(value) {
  return String(value).charAt(0).toUpperCase() + String(value).slice(1);
}

function slugify(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function selectedCompareModels() {
  return [...compareModels.querySelectorAll("input:checked")].map((input) => input.value);
}

async function waitForReportImages(timeoutMs = 5000) {
  // Synoptic images are selected asynchronously, before they enter the DOM.
  const readyDeadline=Date.now()+20000;
  while(reportFrame.contentDocument?.querySelector('[data-synoptic-state="loading"]')&&Date.now()<readyDeadline)await new Promise(resolve=>setTimeout(resolve,100));
  const frameDocument = reportFrame.contentDocument;
  if (!frameDocument) return Promise.resolve();
  const images = [...frameDocument.images];
  if (!images.length) return Promise.resolve();
  const imagePromises = images.map((image) => {
    if (image.complete && image.naturalWidth > 0) return Promise.resolve();
    return new Promise((resolve) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    });
  });
  return Promise.race([Promise.all(imagePromises), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
