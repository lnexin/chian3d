"""Project DataV administrative rings onto the terrain grid for picking and drawing."""
import json
from shapely.geometry import shape
from terrain import cache, out, np, project


def children(code):
    return json.loads((cache / f'{code}.json').read_text())['features']


# A single stream of little-endian uint16 pairs, with a vertex count before each
# ring. At 1/12 grid spacing, rounding introduces at most ~53 m per axis.
index = []
stream = open(out / 'regions.bin', 'wb')


def add(feature, level, parent):
    props = feature['properties']
    code = props['adcode']
    geometry = shape(feature['geometry'])
    polygons = list(getattr(geometry, 'geoms', [geometry]))
    largest = max(polygons, key=lambda p: p.area)
    point = largest.centroid
    if not largest.contains(point):
        point = largest.representative_point()
    x,y = project(point.x,point.y)
    start = stream.tell() // 2
    for poly in polygons:
        for ring in [poly.exterior, *poly.interiors]:
            curve = ring.simplify([.006,.004,.0015][level]).segmentize(.045)
            coords = np.column_stack(project(*np.array(curve.xy)))[:-1]
            if len(coords)<3: continue
            packed = np.rint(coords*12).astype('<u2')
            stream.write(len(packed).to_bytes(2,'little'))
            stream.write(packed.tobytes())
    index.append([code, props['name'], parent, level, round(x,2), round(y,2), start, stream.tell()//2])
    if level<2 and props.get('childrenNum'):
        for child in children(code):
            add(child, 2 if child['properties']['level']=='district' else 1, code)


for province in children('provinces'):
    if province['properties']['name']:
        add(province,0,0)
stream.close()
(out / 'regions.json').write_text(json.dumps(index,ensure_ascii=False,separators=(',',':')))
for level in range(3):
    print('省市县'[level],sum(r[3]==level for r in index))
