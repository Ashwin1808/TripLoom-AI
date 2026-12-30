"""Run with docker compose exec -T planner python - < tests/routes.py"""
from itertools import product
import httpx
from app import CATALOG, CITIES, FOCUS, optimize, preferences

count = 0
for city in CITIES:
    response = httpx.get(CATALOG+"/cities/"+city, trust_env=False)
    response.raise_for_status()
    areas = response.json()
    for days,budget,focus in product(range(1,4),[0,5,25,100],FOCUS):
        state = dict(city=city, days=days, budget=budget, interest=focus)
        plan = optimize(state,areas)
        assert len(plan["route"]) == len(set(area for area,_ in plan["route"])) == days
        for area,pair in plan["route"]:
            assert all(stop in areas[area] for stop in pair)
        stops = [stop for _,pair in plan["route"] for stop in pair]
        assert len(set(stop[0] for stop in stops)) == 2*days
        assert sum(stop[2] for stop in stops) == plan["total"] <= budget
        count += 1
state = dict(city="paris",days=2,budget=45,interest="food")
invented = dict(city="barcelona",days=3,budget=999,interest="nature")
assert preferences("make it free",{"state":state},invented) == dict(state,budget=0)
print(count,"route combinations and city preservation passed")
