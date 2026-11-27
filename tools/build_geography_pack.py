"""Prepare a static venue geography pack from clipped WGS84 GeoJSON.

No network or GIS dependencies. Input properties.kind must identify the layer;
--kind can label a single-layer input. Terrain grid JSON is optional.
"""
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('geojson', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--name', required=True)
    parser.add_argument('--bbox', nargs=4, type=float, required=True, metavar=('WEST','SOUTH','EAST','NORTH'))
    parser.add_argument('--source', required=True)
    parser.add_argument('--source-date', required=True)
    parser.add_argument('--kind', choices=['water','land','island','woodland','built-up roughness','shoreline'])
    parser.add_argument('--elevation-grid', type=Path)
    parser.add_argument('--complete-water-mask', action='store_true', help='Assert all water and land/islands are represented within bbox; unmapped areas become land. Do not use for incomplete OSM extracts.')
    args = parser.parse_args()
    pack = json.loads(args.geojson.read_text(encoding='utf-8-sig'))
    if pack.get('type') != 'FeatureCollection':
        parser.error('Input must be a WGS84 GeoJSON FeatureCollection, clipped to the venue.')
    for feature in pack.get('features', []):
        props = feature.setdefault('properties', {})
        if args.kind:
            props['kind'] = args.kind
    pack.update(version=1, name=args.name, bbox=args.bbox, source=args.source, source_date=args.source_date, coverage_complete=args.complete_water_mask)
    if args.elevation_grid:
        pack['elevation_grid'] = json.loads(args.elevation_grid.read_text(encoding='utf-8-sig'))
    # Use exactly the browser validator, before writing any output.
    validator = "const G=require('./web/geography.js');let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{G.validate(JSON.parse(s));});"
    subprocess.run(['node','-e',validator], input=json.dumps(pack), text=True, check=True, cwd=ROOT)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(pack, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    print(f'Wrote {args.output}: {len(pack["features"])} geometries')


if __name__ == '__main__':
    main()
