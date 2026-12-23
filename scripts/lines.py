"""Keep water and transport paths in projected vector coordinates for close views."""
import json
import shapefile
from shapely import prepare
from shapely.geometry import shape
from terrain import cache, out, np, project

country=shape(json.loads((cache/'country.json').read_text())['features'][0]['geometry']).buffer(0)
prepare(country)
features=[]
with open(out/'lines.bin','wb') as stream:
    for layer,file in [('lake','lakes'),('river','rivers_lake_centerlines'),('rail','railroads'),('road','roads')]:
        for feature in shapefile.Reader(str(cache/f'{file}.zip')).iterShapeRecords(bbox=(73,17,136,54)):
            props=feature.record
            rank=props.scalerank
            if layer=='road' and (rank>5 or props.type not in ('Road','Major Highway')): continue
            if rank>8: continue
            geom=shape(feature.shape.__geo_interface__)
            if not country.intersects(geom): continue
            if not country.covers(geom): geom=country.intersection(geom)
            for part in getattr(geom,'geoms',[geom]):
                if part.geom_type not in ('Polygon','LineString') or part.is_empty: continue
                path=part.exterior if layer=='lake' else part
                path=path.segmentize(.035)
                points=np.column_stack(project(*np.array(path.xy)))
                start=stream.tell()//2
                stream.write(np.rint(points*12).astype('<u2').tobytes())
                name=props.name_zh if layer=='river' else ''
                if name=='湄公河': name='澜沧江'
                if name=='布拉马普特拉河': name='雅鲁藏布江'
                features.append([layer,rank,name,start,stream.tell()//2])
(out/'lines.json').write_text(json.dumps(features,separators=(',',':'),ensure_ascii=False))
