"""Closed-loop local smoke test. Run from the repository root."""
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from check import chat

def sample(i):
    start = perf_counter()
    city = ("Rome","Kyoto","Paris")[i % 3]
    result = chat(city+" 3 days food $40")
    assert result["total"] <= 40
    return (perf_counter()-start)*1000

start = perf_counter()
with ThreadPoolExecutor(max_workers=5) as pool:
    times = sorted(pool.map(sample,range(300)))
print(f"300 requests, 5 workers, {300/(perf_counter()-start):.1f} requests/s, p95 {times[284]:.1f} ms")
