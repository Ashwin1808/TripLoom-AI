"""Local admission race. Real accounts, sessions, HTTP and PostgreSQL. No real tickets."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import perf_counter
from uuid import uuid4
from check import Client
import math

def attempt(i):
    gate.wait(timeout=10)
    start=perf_counter()
    try:
        reservation=people[i].call(path,requests[i])
    except AssertionError as error:
        if error.args[0][1]!=409:
            raise
        reservation=None
    return i,reservation,round((perf_counter()-start)*1000,2)

people=[]
try:
    feed=Client().call('/api/walks')
    assert feed['training'], 'Use a local lab'
    event=next(e for e in feed['walks'] if e['capacity']==8 and not e['taken'])
    path='/api/walks/'+event['id']+'/hold'
    count=16
    for _ in range(count):
        user=Client()
        user.call('/api/register',user.creds)
        people.append(user)
    requests=[dict(key=str(uuid4())) for _ in people]
    gate=Barrier(count)
    with ThreadPoolExecutor(count) as pool:
        results=list(pool.map(attempt,range(count)))
    won=[(i,r) for i,r,_ in results if r]
    times=sorted(t for _,_,t in results)
    print(f'{count} synchronized requests · {len(won)} held · {count-len(won)} conflicts')
    print('Hold HTTP latency ms (one burst, nearest rank)',dict(p50=times[7],p95=times[math.ceil(count*.95)-1]))
    assert len(won)==event['capacity']==len({r['seat'] for _,r in won})
    i,r=won[0]
    assert people[i].call(path,requests[i])['id']==r['id']
    people[i].call(path,dict(requests[i],seat=r['seat']),409)
    base='/api/bookings/'+r['id']
    people[(i+1)%count].call(base+'/confirm',{},404)
    for j,b in won:
        assert people[j].call('/api/bookings/'+b['id']+'/confirm',{})['state']=='confirmed'
    assert people[i].call(base+'/confirm',{})['state']=='confirmed'
    assert people[i].call(base+'/cancel',{})['state']=='cancelled'
    people[i].call(base+'/confirm',{},409)
    assert people[i].call(path,requests[i])['state']=='cancelled'
    # Race all eight losing accounts for the single released seat.
    losers=[j for j,b,_ in results if not b]
    gate=Barrier(len(losers))
    for j in losers:
        requests[j]=dict(key=str(uuid4()),seat=r['seat'])
    with ThreadPoolExecutor(len(losers)) as pool:
        last=[b for j,b,t in pool.map(attempt,losers) if b]
    assert len(last)==1 and last[0]['seat']==r['seat']
    public=next(e for e in Client().call('/api/walks')['walks'] if e['id']==event['id'])
    assert public['mine'] is None and public['taken']==list(range(1,9))
    print('PASS · 8 confirmed · 1 cancelled · 8 contenders for the released seat · 1 winner · no oversell')
    print('PASS · cross-account rejection, idempotent replay and anonymous seat privacy')
finally:
    for user in people:
        user.delete()
