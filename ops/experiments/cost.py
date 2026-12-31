"""Estimate the direct model cost using an explicit rate card and observed tokens."""
import argparse
from decimal import Decimal
import json
from urllib.parse import urlencode
from urllib.request import urlopen

p = argparse.ArgumentParser()
p.add_argument("--input",type=Decimal,required=True,help="USD per million input tokens")
p.add_argument("--output",type=Decimal,required=True,help="USD per million output tokens")
p.add_argument("--hourly",type=Decimal,required=True,help="Combined hourly inference fleet capacity cost, USD")
p.add_argument("--minutes",type=int,default=10)
args = p.parse_args()
if min(args.input,args.output,args.hourly)<0 or not 1<=args.minutes<=1440:
    p.error("Use nonnegative rates and 1–1440 minutes.")

def increase(series):
    query = 'sum(increase('+series+'['+str(args.minutes)+'m]))'
    url = 'http://127.0.0.1:9090/api/v1/query?'+urlencode(dict(query=query))
    data = json.load(urlopen(url,timeout=5))['data']['result']
    if not data:
        raise SystemExit("Insufficient samples for "+series+". Generate traffic and wait for two scrapes.")
    return Decimal(data[0]['value'][1])

incoming = increase('triploom_tokens_total{direction="input"}')
outgoing = increase('triploom_tokens_total{direction="output"}')
ok = increase('triploom_requests_total{route="/api/chat",status="200"}')
if ok<=0:
    raise SystemExit("No observed successful chats in this interval.")
cost = (incoming*args.input + outgoing*args.output)/1_000_000 + args.hourly*args.minutes/60
print(f"Estimated {ok:.1f} successful turns, {incoming:.0f} input and {outgoing:.0f} output tokens")
print(f"Estimated inference spend per 1,000 successful chat turns USD {cost*1000/ok:.2f}")
