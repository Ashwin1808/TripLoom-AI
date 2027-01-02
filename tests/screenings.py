"""Optional exhaustive read-only local inventory test for a fresh V4 practice lab."""
from concurrent.futures import ThreadPoolExecutor
from check import Client
import datetime
from zoneinfo import ZoneInfo
c=Client()
cities=c.call('/api/cinema')['cities']
assert set(cities)==set(c.call('/api/destinations'))
def visit(city):
    c=Client()
    visited=set()
    for day in range(1,8):
        data=c.call('/api/cinema?city='+city+'&day='+str(day))
        assert len(data['shows'])==16
        localdate=datetime.datetime.fromisoformat(data['now'].replace('Z','+00:00')).astimezone(ZoneInfo(cities[city])).date()
        for show in data['shows']:
            dt=datetime.datetime.fromisoformat(show['starts'].replace('Z','+00:00')).astimezone(ZoneInfo(cities[city]))
            assert (dt.date()-localdate).days==day,(dt,localdate)
            seatmap,=c.call('/api/walks?show='+show['id'])['walks']
            assert show['id'] not in visited
            assert seatmap['capacity']==show['capacity']==24
            assert seatmap['paise']==show['paise']
            assert seatmap['title']==show['title']
            assert seatmap['mine'] is None
            visited.add(show['id'])
    return city,len(visited)
with ThreadPoolExecutor(4) as pool:
    result=list(pool.map(visit,cities))
    assert sum(r[1] for r in result)==2464
    for city,n in result:print('PASS',city,n,'showings verified')
print('PASS 2,464 distinct screenings, matching seats, date, title, price and capacity')
