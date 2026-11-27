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
