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
