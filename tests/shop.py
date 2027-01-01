"""Disposable local accounts only. Requires local OTP and payment simulation."""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import Request,urlopen
from check import Client,BASE

alice,bob=Client(),Client()
for user in [alice,bob]:
    user.call('/api/register',user.creds)

def download(user,path,status):
    try:
        r=urlopen(Request(BASE+path+'/download',headers={'Cookie':user.cookie}))
    except HTTPError as e:
        r=e
    with r:
        assert r.status==status,r.status
        if status==200:
            assert r.read().count(b'My notes')==12

try:
    state=alice.call('/api/shop')
    assert state['inbox'] and state['provider']=='sandbox' and len(state['guides'])==22
    q=alice.call('/api/shop/ask',{'question':'Which garden can I visit in Kyoto?'})
    print(q)
    assert q['sku']=='kyoto' and q['generated'] and '#' in q['source']
    assert 'source' not in alice.call('/api/shop/ask',{'question':'zzqzzzz'})
    def challenge():
        cid=alice.call('/api/shop/code',{'sku':'kyoto','email':'guest@example.test'})['id']
        return dict(id=cid,code=subprocess.check_output(
            ['docker','exec',os.environ.get('WEB_CONTAINER','triploom-agent-web-1'),'cat','/tmp/otp-'+cid],text=True).strip())
    payload=challenge()
    verify='/api/shop/verify'
    for _ in range(5):
        alice.call(verify,dict(payload,code=str((int(payload['code'])+1)%1000000).zfill(6)),400)
    alice.call(verify,payload,400)
    payload=challenge()
    bob.call(verify,payload,400)
    def race(_):
        try:
            alice.call(verify,dict(payload,paise=1))
            return 200
        except AssertionError as err:
            assert err.args[0][1]==400
            return 400
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(race,range(2)))==[200,400]
    orders=alice.call('/api/shop')['orders']
    assert len(orders)==1 and orders[0]['paise']==24900
    path='/api/shop/orders/'+payload['id']
    download(alice,path,404)
    bob.call(path,{'simulate':True},404)
    for _ in range(2):
        assert alice.call(path,{'simulate':True})['status']=='paid'
    download(alice,path,200)
    download(bob,path,404)
    print('PASS · retrieval, generation, lockout, concurrent replay, pricing, ownership and fulfillment')
finally:
    alice.delete()
    bob.delete()
