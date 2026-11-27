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
