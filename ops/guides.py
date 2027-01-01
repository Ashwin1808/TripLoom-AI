"""Build the versioned digital merchandise from the same sources as Java."""
from pathlib import Path
import json
root = Path(__file__).resolve().parents[1]
catalog = root/'catalog'
tips = json.loads((catalog/'tips.json').read_text())
packs = []
for city,price,title in [
    ('ooty',149,'Tea, lakes & hill walks'), ('goa',169,'Beaches & old towns'),
    ('jaipur',159,'Bazaars & palaces'), ('munnar',149,'Spices & tea gardens'),
    ("bengaluru",149,"Gardens & markets"),
    ("chennai",149,"Seafront & temples"),
    ("mumbai",149,"Harbour & promenades"),
    ("delhi",149,"Forts & gardens"),
    ("hyderabad",149,"Pearls & old lanes"),
    ("kochi",149,"Harbour & spice trade"),
    ("kolkata",149,"Bookshops & riverfront"),
    ("pune",149,"Wadas & food streets"),
    ("coimbatore",149,"Lakes & textile lanes"),
    ("mysuru",149,"Palace & bazaars"),
    ("madurai",149,"Temple towers & markets"),
    ("ahmedabad",149,"Pols & riverfront"),
    ('kyoto',249,'Gardens & tea houses'), ('paris',199,'Cafés & galleries'),
    ('rome',229,'Piazzas & ruins'), ('tokyo',279,'Markets & shrines'),
    ('london',189,'Parks & museums'), ('barcelona',219,'Art & the coast')]:
    areas = json.loads((catalog/(city+'.json')).read_text())
    stops = [dict(area=area,name=name,theme=theme,usd=cost,note=tips[name])
             for area,items in areas.items() for name,theme,cost in items]
    packs.append(dict(sku=city,title=title,paise=price*100,stops=stops))
(root/'web/guides.json').write_text(json.dumps(packs,ensure_ascii=False,indent=2)+'\n')
