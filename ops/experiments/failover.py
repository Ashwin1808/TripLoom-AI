"""Use the local standby profile. Stop only the primary Compose service and always restart it."""
from pathlib import Path
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/"tests"))
from check import Client

def compose(*args):
    return subprocess.run(["docker","compose","-f","compose.yaml","-f","compose.failover.yaml",*args],
                          cwd=root,check=True,capture_output=True,text=True).stdout

user=Client()
assert not user.call("/readyz")["hosted"]
assert compose("ps","-q","standby").strip(), "Start compose.failover.yaml first"
assert compose("exec","-T","planner","printenv","STANDBY_URL").strip()=="http://standby:8080/v1"
user.call("/api/register",user.creds)
try:
    compose("stop","inference")
    start=time.monotonic()
    assert user.call("/readyz")["ok"]
    result=user.call("/api/chat",{"message":"Kyoto 2 days nature $45"})
    assert result["plan"]["model"]=="Backup model" and result["plan"]["total"]<=45
    print("Standby served a complete itinerary in",round(time.monotonic()-start,2),"seconds",flush=True)
finally:
    try:
        compose("start","inference")
        for _ in range(60):
            if compose("ps","--format","{{.Health}}","inference").strip()=="healthy":
                print("Primary healthy")
                break
            time.sleep(2)
        else:
            raise SystemExit("Check inference health")
    finally:
        user.delete()
