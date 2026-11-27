"""Dependency-free Skew-T/log-P calculations (hPa, Celsius, metres, knots).

Liquid-water pseudoadiabats integrate the pressure-coordinate moist-lapse
equation documented by MetPy. LCL uses Bolton's approximation. No CAPE/CIN
is inferred from the sparse model profile.
"""
import math
from html import escape

KAPPA = 287.05 / 1004.0


def dewpoint(t, rh):
    if t is None or rh is None or not 0 < rh <= 100:
        return None
    g = math.log(rh / 100) + 17.67 * t / (243.5 + t)
    return 243.5 * g / (17.67 - g)


def mixing_temperature(r, p):
    e = r * p / (0.622 + r)
    g = math.log(e / 6.112)
    return 243.5 * g / (17.67 - g)


def moist_temperature(t, p0, p1):
    """RK4 integration, with pressure steps no larger than 2 hPa."""
    n = max(1, math.ceil(abs(p1 - p0) / 2))
    h = (p1 - p0) / n
    tk = t + 273.15
    def slope(p, k):
        e = 6.112 * math.exp(17.67 * (k - 273.15) / (k - 29.65))
        r = 0.622 * e / max(0.1, p - e)
        return (287.05 * k + 2.5e6 * r) / (1004 + 2.5e6 ** 2 * r * 0.622 / (287.05 * k * k)) / p
    for i in range(n):
        p = p0 + i * h
        a = slope(p, tk)
        b = slope(p + h / 2, tk + h * a / 2)
        c = slope(p + h / 2, tk + h * b / 2)
        d = slope(p + h, tk + h * c)
        tk += h * (a + 2*b + 2*c + d) / 6
    return tk - 273.15


def parcel(levels):
    valid = [l for l in levels if dewpoint(l.temperature_c, l.relative_humidity_pct) is not None]
    if not valid:
        return None
    base = max(valid, key=lambda l: l.pressure_hpa)
    t = base.temperature_c + 273.15
    td = dewpoint(base.temperature_c, base.relative_humidity_pct) + 273.15
    tl = 1 / (1 / (td - 56) + math.log(t / td) / 800) + 56
    pl = base.pressure_hpa * (tl / t) ** (1 / KAPPA)
    points = []
    for p in sorted(set([base.pressure_hpa, pl] + list(range(100, 1051, 5))), reverse=True):
        if 100 <= p <= base.pressure_hpa:
            temp = t * (p / base.pressure_hpa) ** KAPPA - 273.15 if p >= pl else moist_temperature(tl - 273.15, pl, p)
            points.append((temp, p))
    return dict(points=points, lcl_pressure=pl, lcl_temperature=tl-273.15, base=base,
                lcl_agl=max(0, 125 * (t-td)))


def sounding_notes(profile):
    levels = sorted(profile.levels, key=lambda l: -l.pressure_hpa)
    result = []
    lifted = parcel(levels)
    if lifted:
        base = lifted['base']
        result.append(f"Parcel starts at {base.pressure_hpa:g} hPa. Approximate LCL {lifted['lcl_pressure']:.0f} hPa, about {lifted['lcl_agl']:.0f} m above the parcel origin; a cloud-base guide if air is lifted, not a cloud forecast.")
    thermal = [l for l in levels if l.temperature_c is not None and l.pressure_hpa >= 700]
    inversions = [(a, b) for a, b in zip(thermal, thermal[1:]) if b.temperature_c - a.temperature_c >= 0.5]
    if inversions:
        a, b = inversions[0]
        result.append(f"Low-level inversion: temperature rises {b.temperature_c-a.temperature_c:.1f} C between {a.pressure_hpa:g} and {b.pressure_hpa:g} hPa. This can restrict vertical mixing and access to stronger winds aloft.")
    elif len(thermal) >= 2:
        result.append("No inversion of at least 0.5 C is resolved between the available levels below 700 hPa; thinner stable layers may be missed.")
    if len(thermal) < 2:
        result.append("Insufficient low-level temperature data to assess inversions.")
    winds = [l for l in levels if l.wind_speed_kt is not None and l.wind_direction_deg is not None and l.pressure_hpa >= 850]
    if len(winds) >= 2:
        a, b = winds[0], winds[-1]
        turn = (b.wind_direction_deg-a.wind_direction_deg+540) % 360-180
        result.append(f"Wind from {a.pressure_hpa:g} to {b.pressure_hpa:g} hPa: {a.wind_speed_kt:.0f} to {b.wind_speed_kt:.0f} kt, turning {abs(turn):.0f} degrees {'clockwise' if turn >= 0 else 'anticlockwise'}. Mixing may transfer some momentum downward; this does not predict a surface shift by itself.")
    d = diagnostics(profile)
    if d['tcon_c'] is not None:
        height = f"{d['ccl_agl']:.0f} m above parcel origin" if d['ccl_agl'] is not None else "height unavailable"
        result.append(f"Convective temperature about {d['tcon_c']:.1f} C; CCL {d['ccl_pressure']:.0f} hPa ({height}). A falling CCL alone does not establish stronger turbulence.")
    if d['upper_rh'] is not None:
        result.append(f"Mean sampled RH between 500 and 300 hPa: {d['upper_rh']:.0f}%. Drying needs comparison across time; dryness alone does not identify a front or predict rain ending.")
    if d['marine_delta'] is not None:
        delta = d['marine_delta']
        tendency = 'stable' if delta > 0.5 else 'unstable' if delta < -0.5 else 'near neutral'
        result.append(f"Air minus water temperature {delta:+.1f} C: {tendency} marine surface tendency. This temperature difference is a proxy, not a heat-flux or turbulence measurement; model sea temperature may not represent shallow harbour water.")
    if d['ri_layers']:
        low = min(d['ri_layers'], key=lambda row: row['ri'])
        result.append(f"Lowest resolved low-level layer Richardson estimate {low['ri']:.2f} across {low['lower_m']:.0f}-{low['upper_m']:.0f} m above parcel origin. Negative suggests buoyant instability; 0-0.25 can favour shear instability. These are finite-layer estimates, not resolved gradient Ri or proof of turbulence.")
    result.append("Model sounding with sparse vertical levels. Parcel ascent assumes no entrainment and liquid-water saturation; CAPE/CIN and storm severity are not diagnosed here. No automatic mean-wind or gust uplift is applied from these diagnostics.")
    return result


def diagnostics(profile):
    """CCL/TCON and layer Ri, using only observed model fields, without gap filling.

    Ri uses virtual potential temperature and vector wind differences on adjacent
    pressure levels. Surface 2 m T / 10 m wind are excluded from Ri because they
    are not co-located. Heights are relative to the parcel origin, not fabricated
    10/50/100 m samples. Missing/zero shear returns no Ri, never infinity.
    """
    levels = sorted(profile.levels, key=lambda l: -l.pressure_hpa)
    lifted = parcel(levels)
    d = dict(tcon_c=None, ccl_pressure=None, ccl_agl=None, upper_rh=None,
             marine_delta=None, ri_layers=[])
    if not lifted:
        return d
    base = lifted['base']
    origin = base.geopotential_height_m
    td = dewpoint(base.temperature_c, base.relative_humidity_pct)
    e = 6.112 * math.exp(17.67 * td / (td+243.5))
    r = 0.622 * e / (base.pressure_hpa-e)
    if base.relative_humidity_pct >= 99.999:
        d.update(tcon_c=base.temperature_c,ccl_pressure=base.pressure_hpa,ccl_agl=0 if origin is not None else None)
    # First crossing of the origin mixing ratio with environmental temperature.
    for a,b in zip(levels,levels[1:]):
        if d["ccl_pressure"] is not None: break
        if a.pressure_hpa > base.pressure_hpa or a.temperature_c is None or b.temperature_c is None:
            continue
        da = a.temperature_c-mixing_temperature(r,a.pressure_hpa)
        db = b.temperature_c-mixing_temperature(r,b.pressure_hpa)
        if da >= 0 and db <= 0:
            f = da/(da-db) if da != db else 0
            p = math.exp(math.log(a.pressure_hpa)+f*math.log(b.pressure_hpa/a.pressure_hpa))
            t = a.temperature_c+f*(b.temperature_c-a.temperature_c)
            d.update(tcon_c=(t+273.15)*(base.pressure_hpa/p)**KAPPA-273.15,ccl_pressure=p)
            if origin is not None and a.geopotential_height_m is not None and b.geopotential_height_m is not None:
                d['ccl_agl'] = a.geopotential_height_m+f*(b.geopotential_height_m-a.geopotential_height_m)-origin
            break
    humidities=[l.relative_humidity_pct for l in levels if 300<=l.pressure_hpa<=500 and l.relative_humidity_pct is not None]
    if humidities: d['upper_rh']=sum(humidities)/len(humidities)
    if base.is_surface and profile.water_temperature_c is not None:
        d['marine_delta']=base.temperature_c-profile.water_temperature_c
    def theta_v(l):
        td=dewpoint(l.temperature_c,l.relative_humidity_pct)
        if td is None: return None
        e=6.112*math.exp(17.67*td/(td+243.5))
        q=0.622*e/(l.pressure_hpa-0.378*e)
        return (l.temperature_c+273.15)*(1000/l.pressure_hpa)**KAPPA*(1+0.61*q)
    for a,b in zip(levels,levels[1:]):
        if a.is_surface or b.is_surface or origin is None: continue
        if any(v is None for v in (a.geopotential_height_m,b.geopotential_height_m,a.wind_speed_kt,b.wind_speed_kt,a.wind_direction_deg,b.wind_direction_deg)): continue
        dz=b.geopotential_height_m-a.geopotential_height_m
        if dz<=0 or b.geopotential_height_m-origin>2000: continue
        ta,tb=theta_v(a),theta_v(b)
        if ta is None or tb is None: continue
        def uv(l):
            speed=l.wind_speed_kt*0.514444
            return (-speed*math.sin(math.radians(l.wind_direction_deg)),-speed*math.cos(math.radians(l.wind_direction_deg)))
        ua,va=uv(a);ub,vb=uv(b)
        shear2=(ub-ua)**2+(vb-va)**2
        if shear2<1e-6: continue
        ri=9.80665/((ta+tb)/2)*(tb-ta)*dz/shear2
        d['ri_layers'].append(dict(lower_m=a.geopotential_height_m-origin,upper_m=b.geopotential_height_m-origin,ri=ri))
    return d


def skewt_svg(profile, wind_barb):
    levels = sorted([l for l in profile.levels if 100 <= l.pressure_hpa <= 1050], key=lambda l: -l.pressure_hpa)
    left, top, w, h = 70, 38, 540, 510
    y = lambda p: top + h * math.log(p / 100) / math.log(1050 / 100)
    x = lambda t, p: left + (t + 40) * w / 90 + (top+h-y(p)) * 0.72
    def path(points, color, width=1, dash=''):
        coords = ' '.join(f'{x(t,p):.2f},{y(p):.2f}' for t,p in points)
        return f'<polyline points="{coords}" fill="none" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}" />'
    parts = ['<rect width="760" height="600" fill="white"/>',
             f'<text x="70" y="20" font-size="13">{escape(profile.time_label)} | {escape(profile.model_name)} | Skew-T / log-P</text>',
             '<defs><clipPath id="skewt-clip"><rect x="70" y="38" width="540" height="510"/></clipPath></defs>',
             '<rect x="70" y="38" width="540" height="510" fill="#fcfdfd" stroke="#aab6bf"/>']
    for p in (1000,925,850,700,600,500,400,300,200,100):
        parts.append(f'<text x="60" y="{y(p)+4:.1f}" text-anchor="end" font-size="12">{p}</text>')
    for t in range(-40,51,10):
        parts.append(f'<text x="{x(t,1050):.1f}" y="568" text-anchor="middle" font-size="12">{t}</text>')
    parts.append('<g clip-path="url(#skewt-clip)">')
    ps = list(range(1050,99,-5))
    for p in (1000,925,850,700,600,500,400,300,200,100):
        parts.append(f'<path d="M70 {y(p):.1f} H610" stroke="#dce3e8"/>')
    for t in range(-120,51,10):
        parts.append(path([(t,1050),(t,100)], '#8ea9bc' if t==0 else '#dce3e8'))
    for theta in range(250,451,10):
        parts.append(path([(theta*(p/1000)**KAPPA-273.15,p) for p in ps], '#dfc3b3'))
    for t in range(-20,41,5):
        points=[]; temp=t; prev=1050
        for p in ps:
            temp=moist_temperature(temp,prev,p); points.append((temp,p)); prev=p
        parts.append(path(points,'#bdd8c3'))
    for r in (0.4,1,2,4,8,12,16):
        parts.append(path([(mixing_temperature(r/1000,p),p) for p in ps if p>=400], '#b6bb8d',1,'3 4'))
    lifted=parcel(levels)
    if lifted:
        parts.append(path(lifted['points'],'#8751a1',2,'7 4'))
        pl=lifted['lcl_pressure']
        if 100<=pl<=1050:
            parts.append(f'<circle cx="{x(lifted["lcl_temperature"],pl):.1f}" cy="{y(pl):.1f}" r="4" fill="#8751a1"/><text x="{x(lifted["lcl_temperature"],pl)+7:.1f}" y="{y(pl)-6:.1f}" font-size="12">LCL</text>')
    # Separate segments at missing values, rather than bridging missing layers.
    for color, getter in [('#b84b42',lambda l:l.temperature_c),('#1e6a8d',lambda l:dewpoint(l.temperature_c,l.relative_humidity_pct))]:
        segment=[]
        for l in levels:
            t=getter(l)
            if t is None:
                if segment: parts.append(path(segment,color,2.8))
                segment=[]
            else: segment.append((t,l.pressure_hpa))
        if segment: parts.append(path(segment,color,2.8))
    parts.append('</g>')
    last_wind_y = None
    for l in levels:
        if l.wind_speed_kt is not None and l.wind_direction_deg is not None:
            wind_y = y(l.pressure_hpa)
            if last_wind_y is None or abs(wind_y-last_wind_y) >= 24:
                parts.append(wind_barb(665,wind_y,l.wind_direction_deg,l.wind_speed_kt))
                last_wind_y = wind_y
    parts.append('<text x="720" y="20" text-anchor="middle" font-size="12">Wind kt</text><text x="12" y="20" font-size="12">hPa</text><text x="340" y="590" text-anchor="middle" font-size="12">Temperature C at 1050 hPa</text>')
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 600" role="img" aria-label="Skew-T log-pressure sounding">'+''.join(parts)+'</svg>'
