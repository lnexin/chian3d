"""Download source files into a reusable, untracked cache."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from math import atan, degrees, sinh, pi
import json, subprocess
from shapely.geometry import shape, box

cache = Path('.data')
cache.mkdir(exist_ok=True)

def fetch(path, url):
    if not path.exists():
        subprocess.run(['curl','-fsSL','--retry','3',url,'-o',str(path)+'.part'], check=True)
        Path(str(path)+'.part').rename(path)

for name, suffix in [('country',''),('provinces','_full')]:
    fetch(cache / f'{name}.json',f'https://geo.datav.aliyun.com/areas_v3/bound/100000{suffix}.json')
for name in ['roads','railroads','rivers_lake_centerlines','lakes']:
    group = 'cultural' if name in ('roads','railroads') else 'physical'
    fetch(cache / f'{name}.zip',f'https://naturalearth.s3.amazonaws.com/10m_{group}/ne_10m_{name}.zip')

china = shape(json.loads((cache/'country.json').read_text())['features'][0]['geometry']).buffer(0.3)
def lat(y): return degrees(atan(sinh(pi*(1-2*y/128))))
def lng(x): return x*360/128-180
def tile(xy):
    x,y = xy
    if china.intersects(box(lng(x),lat(y+1),lng(x+1),lat(y))):
        fetch(cache / f'{x}-{y}.png',f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/7/{x}/{y}.png')

with ThreadPoolExecutor(8) as pool:
    list(pool.map(tile, [(x,y) for x in range(89,113) for y in range(40,64)]))

def cities(feature):
    code = feature['properties']['adcode']
    if feature['properties'].get('childrenNum') and code not in (110000,120000,310000,500000,810000,820000):
        fetch(cache / f'{code}.json',f'https://geo.datav.aliyun.com/areas_v3/bound/{code}_full.json')

with ThreadPoolExecutor(4) as pool:
    list(pool.map(cities, json.loads((cache/'provinces.json').read_text())['features']))

# Direct-administered municipalities and SARs expose districts at the first level.
with ThreadPoolExecutor(5) as pool:
    parents = [110000,120000,310000,500000,810000,820000]
    for path in cache.glob('??0000.json'):
        for item in json.loads(path.read_text())['features']:
            props = item['properties']
            if props.get('level') == 'city' and props.get('childrenNum'):
                parents.append(props['adcode'])
    def districts(code):
        fetch(cache / f'{code}.json',f'https://geo.datav.aliyun.com/areas_v3/bound/{code}_full.json')
    list(pool.map(districts,parents))
