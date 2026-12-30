"""Exercise the actual HTTP, inference and persistence paths using disposable accounts."""
import json
import os
from secrets import token_hex
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = os.getenv("BASE_URL","http://127.0.0.1:8080")
if not BASE.startswith(("http://127.0.0.1:", "http://localhost:")):
    raise SystemExit("Use a disposable local test stack.")


class Client:
    def __init__(self):
        self.cookie = ""
        self.creds = {"username":"check_"+token_hex(6), "password":token_hex(18)}

    def call(self,path,data=None,status=200,method=None,origin=BASE):
        headers = {"Origin":origin,"X-Triploom":"1","Content-Type":"application/json","Cookie":self.cookie}
        request = Request(BASE+path, json.dumps(data).encode() if data is not None else None,
                          headers,method=method)
        try:
            response = urlopen(request,timeout=110)
        except HTTPError as err:
            response = err
        with response:
            result = json.load(response)
            assert response.status==status,(path,response.status,status,result.get("error"))
            cookie = response.headers.get("Set-Cookie")
            if cookie:
                assert "HttpOnly" in cookie and "SameSite=Strict" in cookie
                self.cookie=cookie.split(";")[0]
            return result

    def delete(self):
        self.call("/api/account",{"password":self.creds["password"]},method="DELETE")


def verify():
    alice,bob,old=Client(),Client(),Client()
    ready=alice.call("/readyz")
    assert ready["ok"] and not ready["hosted"],"Only run against the local model"
    alice.call("/api/chat",{"message":"Rome"},401)
    alice.call("/api/register",alice.creds,403,origin="https://unrelated.invalid")
    alice.call("/api/register",dict(alice.creds,password="short"),400)
    code=alice.call("/api/register",alice.creds)["recovery"]
    assert len(code)>=40
    bob.call("/api/register",bob.creds)
    alice.call("/api/register",alice.creds,409)
    old.cookie=alice.cookie
    alice.call("/api/logout",{})
    old.call("/api/trips",status=401)
    alice.call("/api/login",dict(alice.creds,password=token_hex(18)),401)
    alice.call("/api/login",alice.creds)
    alice.call("/api/chat",{"message":"x"*9000},413)
    alice.call("/api/chat",{"message":"Unknown destination"},422)
    first=alice.call("/api/chat",{"message":"Paris 2 days food $45"})
    assert first["history"][0]["answer"] and first["plan"]["model"]==ready["model"]
    assert first["plan"]["total"]<=45
    path="/api/trips/"+first["id"]
    update=dict(id=first["id"],revision=first["revision"],message="make it free")
    bob.call(path,status=404)
    bob.call(path,{},404,method="DELETE")
    bob.call("/api/chat",update,404)
    assert bob.call("/api/trips")==[]
    revised=alice.call("/api/chat",update)
    assert revised["plan"]["state"]==dict(city="paris",days=2,budget=0,interest="food")
    assert revised["plan"]["total"]==0 and len(revised["history"])==2
    reply=revised["history"][-1]["answer"]
    names=[name for _,pair in revised["plan"]["route"] for name,_,_ in pair]
    assert any(name in reply for name in names)
    assert "Panthéon" not in reply
    alice.call("/api/chat",update,409)
    old.cookie=alice.cookie
    alice.creds["password"]=token_hex(18)
    reset=alice.call("/api/recover",dict(alice.creds,code=code))
    assert reset["recovery"]!=code
    old.call("/api/trips",status=401)
    old.call("/api/recover",dict(alice.creds,code=code),401)
    assert alice.call(path)["history"]==revised["history"]
    alice.call(path,{},method="DELETE")
    alice.call(path,status=404)
    old.cookie=alice.cookie
    alice.delete()
    old.call("/api/trips",status=401)
    bob.delete()
    print("Session, authorization, ownership, AI, revision, history, recovery, and deletion checks passed.")


if __name__=="__main__":
    verify()
