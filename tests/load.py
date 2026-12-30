"""Bounded real local inference benchmark. Five requests in sequence, one user."""
from check import Client
from statistics import median
from time import perf_counter

client=Client()
assert not client.call("/readyz")["hosted"],"Local model only"
client.call("/api/register",client.creds)
samples=[]
try:
    for city in ("London","Barcelona","Tokyo","Kyoto","Rome"):
        start=perf_counter()
        result=client.call("/api/chat",{"message":city+" 2 days culture $40"})
        elapsed=perf_counter()-start
        plan=result["plan"]
        assert plan["total"]<=40 and plan["state"]["city"]==city.lower()
        samples.append(elapsed)
        print(city,round(elapsed,2),"s",flush=True)
    print("Local generation median",round(median(samples),2),"s, maximum",round(max(samples),2),"s")
finally:
    client.delete()
