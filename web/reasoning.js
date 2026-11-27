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
