"""Project Terrarium tiles to a Lambert grid; bake relief lighting at several scales."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

cache = Path('.data')
out = Path('public/data')
out.mkdir(exist_ok=True, parents=True)
size = (4096, 3456)
n = np.sin(np.radians(36))
r0 = 6371 * np.cos(np.radians(36)) / n
k = np.tan(np.radians(63))

def project(lon, lat):
    r = r0 * (k / np.tan(np.radians(45 + lat/2))) ** n
    t = n * np.radians(lon - 105)
    return (r*np.sin(t)+2760)/1.25, (r*np.cos(t)-r0+2210)/1.25

def elevation():
    tiles = np.zeros((24*256,24*256), np.float32)
    for path in cache.glob('[0-9]*-[0-9]*.png'):
        i,j = map(int,path.stem.split('-'))
        i,j = (i-89)*256, (j-40)*256
        rgb = np.array(Image.open(path).convert('RGB'), np.float32)
        tiles[j:j+256,i:i+256] = rgb[:,:,0]*256 + rgb[:,:,1] + rgb[:,:,2]/256 - 32768
    x = np.arange(size[0]) * 1.25 - 2760
    y = np.arange(size[1])[:,None] * 1.25 - 2210 + r0
    lon = 105 + np.degrees(np.arctan2(x,y)/n)
    lat = 2*np.arctan(k*(r0/np.hypot(x,y))**(1/n))-np.pi/2
    u = (lon+180)/360*32768 - 89*256 - .5
    v = (1-np.arcsinh(np.tan(lat))/np.pi)*16384 - 40*256 - .5
    return map_coordinates(tiles,[v,u], order=1).clip(0), lon.astype('f'), np.degrees(lat).astype('f')

def relief():
    dem,lon,lat = elevation()
    Image.fromarray(colorize(dem,lon,lat)).save(out/'relief.webp', quality=93, method=5)

def colorize(dem,lon,lat,detail=False,fine=False):
    light = np.zeros_like(dem)
    scales = [(0,.44),(1.6,.31),(5,.25),(13,.17)] if detail else [(0,.48),(1.4,.32),(5,.22),(15,.13)]
    if fine:
        scales = [(0,.20),(1.8,.29),(6,.33),(16,.31)]
    for scale, weight in scales:
        h = gaussian_filter(dem,scale) if scale else dem
        dy,dx = np.gradient(h)
        if detail:
            dy *= 8 if fine else 2.5
            dx *= 8 if fine else 2.5
        slope = np.sqrt(dx*dx + dy*dy)
        light += weight * ((dx*.8 + dy*.6)/(slope+78) - .24*slope/(slope+155))
    light += .13*np.tanh((dem-gaussian_filter(dem,7))/280)
    if detail:
        light=.74*np.tanh(light*1.03)
    # Warm dry basins in the northwest, snow at high elevation and northern summits.
    dry = np.clip((lat-34)*.23+(102-lon)*.09,0,1)*np.clip((119-lon)/10,0,1)
    dry *= np.clip((4000-dem)/1100,0,1)
    stops = [0,150,400,800,1200,1800,2400,3200,4000,4700,5100,5500,5900,6500]
    land = ['326853','49835b','6d995c','96a85f','b8b164','c6a365','bb8954','a7734c','966047','a97860','c9a78d','e5dbce','f3f4f3','ffffff']
    desert = ['9c864e','b4995d','c1a363','dfbc7d','d7ad72','bb8f5a','b7895a','9b704d','976046',*land[9:]]
    z = dem+np.clip((lat-37)*115,0,1450)*np.clip((dem-2000)/1500,0,1)
    rgb = np.empty((*dem.shape,3),'uint8')
    for i in range(3):
        def color(palette):
            return np.interp(z,stops,[int(c[2*i:2*i+2],16) for c in palette]).astype('f')
        base = color(land)*(1-dry) + color(desert)*dry
        rgb[:,:,i] = np.clip(base*(1+light*1.24) + np.maximum(-light,0)*[0,9,30][i],0,255)
    return rgb

if __name__ == '__main__':
    relief()
