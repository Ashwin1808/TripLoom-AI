"""Full HTTP paths, one real generation per displayed destination. Run locally."""
import time
from check import Client

cities=Client().call('/api/destinations')
assert len(cities)==22
client=Client()
assert client.call('/readyz')['hosted'] is False
client.call('/api/register',client.creds)
try:
    started=time.monotonic()
    for n,city in enumerate(cities):
        if n and n%8==0:
            time.sleep(max(0,62-(time.monotonic()-started)))
            started=time.monotonic()
        amount='₹2500' if n<16 else '$60'
        trip=client.call('/api/chat',dict(message=f'{city}, 2 days, {amount}'))
        plan=trip['plan']
        assert plan['state']['city']==city and len(plan['route'])==2
        assert plan['total']<=plan['state']['budget']
        assert client.call('/api/trips/'+trip['id'])['plan']==plan
        print('PASS',city,amount,plan['model'],len(plan['notes']),'stops',flush=True)
finally:
    client.delete()
