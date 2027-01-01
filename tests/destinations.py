"""Full HTTP paths, one real generation per displayed destination. Run locally."""
import time
from check import Client

cities="ooty munnar goa jaipur kyoto paris rome tokyo london barcelona".split()
client=Client()
assert client.call('/readyz')['hosted'] is False
client.call('/api/register',client.creds)
try:
    started=time.monotonic()
    for n,city in enumerate(cities):
        if n==8:
            time.sleep(max(0,62-(time.monotonic()-started)))
        amount='₹2500' if n<4 else '$60'
        trip=client.call('/api/chat',dict(message=f'{city}, 2 days, {amount}'))
        plan=trip['plan']
        assert plan['state']['city']==city and len(plan['route'])==2
        assert plan['total']<=plan['state']['budget']
        assert client.call('/api/trips/'+trip['id'])['plan']==plan
        print('PASS',city,amount,plan['model'],len(plan['notes']),'stops',flush=True)
finally:
    client.delete()
