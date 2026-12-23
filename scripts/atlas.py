"""Build channel masks, simplified coastlines, inset and searchable place index."""
import json
import shapefile
from PIL import ImageDraw
from shapely.geometry import shape, box
from terrain import cache, out, np, size, project, Image

def read(name):
    return json.loads((cache / f'{name}.json').read_text())['features']

def points(ring):
    return np.column_stack(project(*np.array(ring.xy))).round().astype(int).flatten().tolist()

provinces = read('provinces')
country = shape(read('country')[0]['geometry']).buffer(0)
land, border, water, rail, road, edge = [Image.new('L',size) for _ in range(6)]
maritime = shape(provinces[-1]['geometry'])
coasts = []
for poly in country.geoms:
    path = points(poly.exterior)
    ImageDraw.Draw(land).polygon(path,255)
    ImageDraw.Draw(edge).line(path,255,4)
    if poly.area > .006 and poly.bounds[3] > 18 and not maritime.intersects(poly):
        coasts.append(points(poly.simplify(.014).exterior))

for item in provinces[:-1]:
    region = shape(item['geometry'])
    for poly in getattr(region,'geoms',[region]):
        ImageDraw.Draw(border).line(points(poly.exterior),255,2)

for name, image in [('rivers_lake_centerlines',water), ('lakes',water), ('railroads',rail), ('roads',road)]:
    draw = ImageDraw.Draw(image)
    for feature in shapefile.Reader(str(cache/f'{name}.zip')).iterShapeRecords(bbox=(73,17,136,54)):
        rank = feature.record.scalerank
        if image is road and (rank>5 or feature.record.type not in ('Road','Major Highway')): continue
        if image is rail and rank>8: continue
        if image is water and rank>8: continue
        geom = shape(feature.shape.__geo_interface__)
        for part in getattr(geom, 'geoms', [geom]):
            if part.geom_type == 'Polygon':
                draw.polygon(points(part.exterior), 240)
            elif image is water:
                draw.line(points(part), 255 if rank<=5 else 195, 3 if rank<=2 else 2 if rank<=5 else 1, joint='curve')
            else:
                draw.line(points(part),255,2 if rank<=4 else 1, joint='curve')

for name, channels in [('geography',(land,border,water)),('routes',(rail,road,edge))]:
    for image in channels[1:] if name=='geography' else channels:
        image.paste(0,mask=land.point(lambda x: 255-x))
    Image.merge('RGB',channels).save(out/f'{name}.png')

inset = Image.new('RGBA',(340,510))
draw = ImageDraw.Draw(inset)
for feature in provinces:
    geom = shape(feature['geometry']).buffer(0).intersection(box(105,2,124,25.5))
    for poly in getattr(geom,'geoms',[geom]):
        if poly.is_empty or poly.geom_type != 'Polygon': continue
        xy = [((x-105)*18,(25.5-y)*20) for x,y in poly.exterior.coords]
        draw.polygon(xy,'#406a78' if feature['properties']['name'] else '#b2ccdb')
        draw.line(xy, '#a5c6d7', 2 if poly.area>.25 else 4)
inset.resize((204,306),Image.Resampling.LANCZOS).save(out/'inset.png')

capitals = '北京 天津 石家庄 太原 呼和浩特 沈阳 长春 哈尔滨 上海 南京 杭州 合肥 福州 南昌 济南 郑州 武汉 长沙 广州 南宁 海口 重庆 成都 贵阳 昆明 拉萨 西安 兰州 西宁 银川 乌鲁木齐 台北 香港 澳门'.split()
places = []
for city,feature in zip(capitals,provinces):
    props = feature['properties']
    places.append([city,*props['center'],props['name']])
for f in sorted(cache.glob('??0000.json')):
    for feat in read(f.stem):
        props = feat['properties']
        name = props['name'].removesuffix('市')
        if name not in capitals and props.get('center') and props['level']=='city':
            places.append([name,*props['center']])
(out/'atlas.json').write_text(json.dumps(dict(coasts=coasts,places=places),ensure_ascii=False,separators=(',',':')))
