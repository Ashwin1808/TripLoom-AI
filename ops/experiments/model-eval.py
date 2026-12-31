"""Exercise real local inference via disposable accounts. Avoid billable endpoints."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"tests"))
from check import Client

agent=Client()
if agent.call('/readyz')['hosted']:
    raise SystemExit('Use local inference for this test.')
agent.call('/api/register',agent.creds)
try:
    trip=None
    turns=[
        ("I want a weekend in Paris, mostly food, under $45", "paris", 2, 45),
        ("Make it free", "paris", 2, 0),
        ("Tokyo 3 days nature $30", "tokyo", 3, 30),
        ("Which stop should I visit first?", "tokyo", 3, 30)
    ]
    for text,city,days,budget in turns:
        payload={"message":text}
        if trip:
            payload.update(id=trip["id"],revision=trip["revision"])
        trip=agent.call('/api/chat',payload)
        plan=trip["plan"]
        assert plan["state"]["city"]==city and len(plan["route"])==days
        assert plan["state"]["budget"]==budget and plan["total"]<=budget
        names=[stop[0] for _,pair in plan["route"] for stop in pair]
        assert any(n in trip["history"][-1]["answer"] for n in names)
        print(city,days,budget,"passed",flush=True)
finally:
    agent.delete()
