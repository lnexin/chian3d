"""Bake offline z11 patches around named administrative centres, not at runtime."""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from detail import cache, out, folder, fetch, sample_grid, read_dem, colorize, Image


def bake(tile):
    x, y = tile
    dem, lon, lat = read_dem(x, y, 11)
    # Shared edge samples keep neighbouring meshes connected. Retain the raw
    # height tiles in the build cache so more areas can be added incrementally.
    z=gaussian_filter(dem,4.8)[42:555:4,42:555:4]
    np.save(cache/'z11'/f'grid-{x}-{y}.npy',z/32)
    rgb = colorize(dem, lon, lat, detail=True, fine=True)[41:-41,41:-41]
    Image.fromarray(rgb).save(folder / f'fine-{x}-{y}.webp',quality=91,method=4)


def height_atlas(ids):
    # One 129 x 129 patch covers 32 national grid units at 4x resolution.
    atlas=np.zeros((((len(ids)+15)//16)*129,16*129),dtype=np.uint8)
    coarse=np.asarray(Image.open(out/'height.png'))
    present=set(ids)
    yy,xx=np.mgrid[:129,:129]
    for i,key in enumerate(ids):
        x,y=key%128,key//128
        z=np.load(cache/'z11'/f'grid-{x}-{y}.npy')
        weight=np.ones_like(z)
        for neighbour,dist in [(key-1,xx),(key+1,128-xx),(key-128,yy),(key+128,128-yy)]:
            if neighbour not in present:
                weight=np.minimum(weight,dist/12)
        base=map_coordinates(coarse,[y*32+yy/4,x*32+xx/4],order=1)
        a,b=(i//16)*129,(i%16)*129
        atlas[a:a+129,b:b+129]=np.rint(z*weight+base*(1-weight)).clip(0,255)
    Image.fromarray(atlas).save(out/'fineheight.png')


def build(names):
    regions=json.loads((out/'regions.json').read_text())
    cells=set()
    for name in names:
        matches=[r for r in regions if r[1]==name or str(r[0])==name]
        if len(matches)!=1:
            raise ValueError(f'{name} 无法唯一定位，请指定行政区代码')
        cx,cy=[round(v/32) for v in matches[0][4:6]]
        cells.update((x,y) for x in range(cx-3,cx+3) for y in range(cy-3,cy+3)
                     if 0<=x<128 and 0<=y<108)
    index=folder/'fine.json'
    ids=set(json.loads(index.read_text())) if index.exists() else set()
    ids.update(y*128+x for x,y in cells)
    if len(ids)>16*31:
        raise ValueError('当前离线高程图集最多容纳 496 个高精度地块')
    cells.update((key%128,key//128) for key in ids if not (cache/'z11'/f'grid-{key%128}-{key//128}.npy').exists())
    files=set()
    for x,y in cells:
        a,b,w,h=sample_grid(x,y,11)[-4:]
        files.update((a+dx,b+dy) for dx in range(w) for dy in range(h))
    print(len(files),'z11 source tiles,',len(cells),'local tiles',flush=True)
    (cache/'z11').mkdir(exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(partial(fetch,zoom=11),sorted(files)))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(bake,sorted(cells)))
    height_atlas(sorted(ids))
    index.write_text(json.dumps(sorted(ids)))


if __name__=='__main__':
    build(sys.argv[1:] or ['青川县','秭归县'])
