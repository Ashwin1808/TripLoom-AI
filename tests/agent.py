"""Exercise a real local model, concurrent replay, isolation and optional planner outage."""
from concurrent.futures import ThreadPoolExecutor
from time import monotonic,sleep
from uuid import uuid4
import os,subprocess
from check import Client,BASE

if os.getenv("DRILL")=="1":
    port=os.getenv("TRIPLOOM_AI_PORT","8094")
    if BASE not in {f"http://localhost:{port}",f"http://127.0.0.1:{port}"}:
        raise SystemExit("Set BASE_URL to your local sh lab port before stopping planner")

alice,bob=Client(),Client()
assert alice.call('/readyz')['hosted'] is False
for user in (alice,bob):
    user.call('/api/register',user.creds)
job=dict(key=str(uuid4()),message='ooty, 2days, $45')
path='/api/runs/'+job['key']
def submit(_):
    return alice.call('/api/runs',job,202)['id']
def outage(stop):
    if os.getenv('DRILL')=='1':
        subprocess.run(['sh','lab','stop' if stop else 'start','planner'],check=True)
try:
    alice.call('/api/runs',dict(key=str(uuid4()),message='Atlantis'),422)
    start=monotonic()
    try:
        outage(True)
        with ThreadPoolExecutor(2) as pool:
            assert list(pool.map(submit,range(2)))==[job['key']]*2
        bob.call(path,status=404)
        alice.call('/api/runs',dict(job,message='Rome'),409)
        if os.getenv('DRILL')=='1':
            for _ in range(150):
                if alice.call(path)["state"]=="retry":
                    print("Observed retry after planner outage",flush=True)
                    break
                sleep(.15)
            else:
                raise AssertionError('Did not observe retry')
    finally:
        outage(False)
    seen=None
    while monotonic()-start < 360:
        r=alice.call(path)
        if (r['state'],r['attempt'])!=seen:
            seen=(r['state'],r['attempt'])
            print('Run',*seen,round(monotonic()-start,2),'s',flush=True)
        assert r['state']!='failed',r
        if r['state']=='done':
            break
        sleep(1)
    assert r['state']=='done'
    assert len(alice.call('/api/trips'))==1
    trip='/api/trips/'+r['result']
    t=alice.call(trip)
    plan=t['plan']
    assert plan['state']['city']=='ooty' and plan['state']['budget']==45
    assert len(plan['route'])==2 and len(plan['notes'])==4
    assert sum(stop[2] for area,pair in plan['route'] for stop in pair)==plan['total']<=45
    assert 1<=len(plan['searches'])<=2
    print('Model',plan['model'],'searches',[s['tool'] for s in plan['searches']])
    if plan['alternative']:
        data={'revision':t['revision']}
        bob.call(trip+'/switch',data,404)
        other=alice.call(trip+'/switch',data)
        assert other['plan']['route']==plan['alternative']['route']
        alice.call(trip+'/switch',data,409)
        print('Route switch and optimistic locking passed')
    assert submit(0)==job['key'] and len(alice.call('/api/trips'))==1
    print('PASS · Ooty, real model, ownership, duplicate submissions, budget and durable save')
finally:
    alice.delete()
    bob.delete()
