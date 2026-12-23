"""Build local 4x detail tiles from the z9 Terrarium DEM, not from the overview image."""
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from math import atan, degrees, sinh, pi
from io import BytesIO
from shapely.geometry import shape, box
from shapely import prepare
from scipy.ndimage import gaussian_filter
from terrain import cache, out, np, Image, map_coordinates, colorize, n, r0, k

source = cache / 'z9'
source.mkdir(exist_ok=True)
folder = out / 'detail'
folder.mkdir(exist_ok=True)
china = shape(json.loads((cache/'country.json').read_text())['features'][0]['geometry']).buffer(.1)
prepare(china)

def lat(y): return degrees(atan(sinh(pi*(1-2*y/512))))
def lng(x): return x*360/512-180

local = threading.local()
def fetch(pair, zoom=9):
    x,y = pair
    tile = cache / f'z{zoom}' / f'{x}-{y}.png'
    if tile.exists(): return
    if not hasattr(local,'session'):
        import requests
        from requests.adapters import HTTPAdapter
        local.session = requests.Session()
        local.session.mount('https://',HTTPAdapter(max_retries=4))
    resp = local.session.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png',timeout=30)
    resp.raise_for_status()
    Image.open(BytesIO(resp.content)).verify()
    tile.write_bytes(resp.content)

def download():
    pairs = [(x,y) for y in range(164,235) for x in range(359,450)
             if china.intersects(box(lng(x),lat(y+1),lng(x+1),lat(y)))]
    print('Terrarium tiles:',len(pairs),flush=True)
    with ThreadPoolExecutor(10) as pool:
        for i,_ in enumerate(pool.map(fetch,pairs)):
            if i%400 == 399: print(i+1,flush=True)

@lru_cache(maxsize=140)
def samples(i,j,zoom=9):
    path=cache/f'z{zoom}'/f'{i}-{j}.png'
    if not path.exists(): return 0
    rgb=np.array(Image.open(path).convert('RGB'),np.float32)
    return rgb[:,:,0]*256 + rgb[:,:,1] + rgb[:,:,2]/256 - 32768

def sample_grid(i,j,zoom):
    factor=2**(zoom-9)
    # Filter across tile boundaries, retaining a 1px gutter for GPU interpolation.
    axis=np.arange(-42,554)+.5
    x=(i*512+axis)*(.3125/factor)-2760
    y=(j*512+axis[:,None])*(.3125/factor)-2210+r0
    lon=105+np.degrees(np.arctan2(x,y)/n)
    lat=2*np.arctan(k*(r0/np.hypot(x,y))**(1/n))-np.pi/2
    u=(lon+180)/360*131072*factor-.5
    v=(1-np.arcsinh(np.tan(lat))/np.pi)*65536*factor-.5
    a,b=int(u.min()//256),int(v.min()//256)
    cols,rows=int(u.max()//256)-a+2,int(v.max()//256)-b+2
    return u,v,lon,np.degrees(lat),a,b,cols,rows

def read_dem(i,j,zoom):
    u,v,lon,lat,a,b,cols,rows=sample_grid(i,j,zoom)
    window=np.empty((rows*256,cols*256),np.float32)
    for dy in range(rows):
        for dx in range(cols):
            window[dy*256:(dy+1)*256,dx*256:(dx+1)*256]=samples(a+dx,b+dy,zoom)
    dem=map_coordinates(window,[v-b*256,u-a*256],order=1).clip(0)
    return dem,lon,lat

def bake(pair):
    i,j=pair
    dem,lon,lat=read_dem(i,j,9)
    # A continuous 1.25 km height grid drives the mesh, labels and hit tests.
    smooth=gaussian_filter(dem,2.9)
    heights[j*128:(j+1)*128,i*128:(i+1)*128]=np.rint(smooth[42:554:4,42:554:4]/32).clip(0,255)
    rgb=colorize(dem,lon,lat,True)[41:-41,41:-41]
    Image.fromarray(rgb).save(folder/f'{i}-{j}.webp',quality=89,method=4)
    return j*32+i

if __name__ == '__main__':
    download()
    heights=np.zeros((3456,4096),np.uint8)
    mask=Image.open(out/'geography.png').getchannel(0)
    needed=[(i,j) for j in range(27) for i in range(32)
            if mask.crop((i*128,j*128,i*128+128,j*128+128)).getbbox()]
    with ThreadPoolExecutor(4) as pool:
        ids=list(pool.map(bake,needed))
    (folder/'index.json').write_text(json.dumps(ids))
    Image.fromarray(heights).save(out/'height.png')
    print(len(ids),'detail tiles')

    # A small seamless, high-pass ground material for very close views. It
    # affects brightness only and is never sampled for elevation or picking.
    stone=samples(405,209)
    texture=stone-gaussian_filter(stone,1.8)
    texture=np.pad(texture,128,mode='symmetric')
    texture=np.clip(128+texture/texture.std()*46,0,255).astype('uint8')
    Image.fromarray(texture).save(out/'surface.png')
