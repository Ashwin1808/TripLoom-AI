"""Opt-in local test against one published screening using two disposable accounts."""
from concurrent.futures import ThreadPoolExecutor
from check import Client

a,b=Client(),Client()
path='/api/studio/'
a.call(path+'seats',{},401)
city='chennai'
films=a.call('/api/live/films?city='+city)['films']
film=films[0]
shows=a.call('/api/live/shows?city='+city+'&id='+film['id'])['sessions']
show=next(s for s in shows if s['price'] and s['status']=='Listed')
request=dict(city=city,id=film['id'],key=show['key'])
registered=[]
try:
    for client in [a,b]:
        client.call('/api/register',client.creds)
        registered.append(client)
    busy=a.call(path+'seats',request)['taken']
    seat=next(n for n in range(1,37) if n not in busy)
    def hold(client):
        try:
            return client.call(path+'seats',dict(request,seat=seat,paise=1))
        except AssertionError as ex:
            assert ex.args[0][1]==409,ex
    with ThreadPoolExecutor(2) as pool:
        results=list(pool.map(hold,[a,b]))
    assert results.count(None)==1
    loser=results.index(None)
    owner,other=[a,b][1-loser],[a,b][loser]
    ticket=results[1-loser]
    assert ticket['paise']==round(show['price']*100)
    key={'id':ticket['id']}
    assert other.call(path+'tickets')['tickets']==[]
    other.call(path+'confirm',key,409)
    other.call(path+'release',key,409)
    owner.call(path+'release',key)
    key={'id':hold(other)['id']}
    for _ in range(2):
        assert other.call(path+'confirm',key)['confirmed']
    other.call(path+'release',key,409)
    assert hold(owner) is None
    assert len(other.call(path+'tickets')['tickets'])==1
    print('PASS · contested seat, server price, ownership, release and idempotent confirmation')
finally:
    for c in registered:
        c.delete()
