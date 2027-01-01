"""Exercise all locations, Qwen selection, price integrity, isolation and duplicate settlement."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
from check import Client
import os

alice,bob=Client(),Client()
feed=alice.call('/api/cinema')
assert feed['training'] and feed['provider']=='sandbox'
assert len(feed['cities'])==22 and set(feed['cities'])==set(alice.call('/api/destinations'))
for city in feed['cities']:
    shows=alice.call('/api/cinema?city='+city+'&day=1')['shows']
    assert len(shows)==len({r['qid'] for r in shows})==16
    assert all(r['city']==city and r['available']<=24 and r['paise']>0 for r in shows)
    seatmap=alice.call('/api/walks?show='+shows[0]['id'])['walks'][0]
    assert seatmap['id']==shows[0]['id'] and seatmap['mine'] is None
print('PASS · 22 city listings, 352 screenings and a seat map in each city')
alice.call('/api/cinema?city=Atlantis',status=400)
alice.call('/api/cinema?day=-1',status=400)
if os.getenv('WITH_MODEL'):
    assert alice.call('/readyz')['hosted'] is False
try:
    for c in (alice,bob):
        c.call('/api/register',c.creds)
    result=alice.call('/api/cinema/ask',dict(city='chennai',day='1',question='Find a Tamil film under ₹300'))
    assert result['show']['title']=='Vikram'
    assert result['mode']==('model' if os.getenv('WITH_MODEL') else 'catalog'),result
    print('PASS ·',result['mode'],result['answer'])
    show=result['show']
    hold=alice.call('/api/walks/'+show['id']+'/hold',dict(key=str(uuid4())))
    path='/api/bookings/'+hold['id']
    alice.call(path+'/confirm',{},409)
    bob.call(path+'/pay',{'simulate':True},404)
    assert not bob.call('/api/tickets')
    assert alice.call(path+'/pay',{'paise':1})['paise']==show['paise']
    def pay(_):
        return alice.call(path+'/pay',{'simulate':True,'paise':1})
    with ThreadPoolExecutor(4) as threads:
        receipts=list(threads.map(pay,range(4)))
    assert all(r['status']=='paid' and r['paise']==show['paise'] and r['id']==hold['id'] for r in receipts)
    ticket,=alice.call('/api/tickets')
    assert ticket['state']=='confirmed' and ticket['status']=='paid'
    alice.call(path+'/cancel',{},409)
    bob.call('/api/walks/'+show['id']+'/hold',dict(key=str(uuid4()),seat=hold['seat']),409)
    print('PASS · free endpoint blocked, owner checks, server price, 4 settlement attempts, 1 confirmed ticket')
finally:
    for c in (alice,bob):
        if c.cookie:
            c.delete()
