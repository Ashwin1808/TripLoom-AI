"""Start the local Triploom cinema stack, or verify an existing instance."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import time
from urllib.request import ProxyHandler, build_opener, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parent
PROJECT = "triploom-live"
PORT = int(os.environ.get("TRIPLOOM_AI_PORT", "8094"))
URL = f"http://localhost:{PORT}"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


LOCAL = build_opener(ProxyHandler({}), NoRedirect())


def run(*args, capture=False):
    result = subprocess.run(args, cwd=ROOT, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def read(path):
    with LOCAL.open(f"http://127.0.0.1:{PORT}" + path, timeout=8) as response:
        return response.read()


def check():
    # Match this checkout's actual assets. A green V2 readiness check isn't enough.
    for path in ["index.html", "site.css", "listings.mjs", "movie.mjs", "boxoffice.mjs", "client.mjs"]:
        if read("/" if path == "index.html" else "/" + path) != (ROOT / "web" / path).read_bytes():
            raise ValueError(f"Running {path} differs from this checkout.")
    health = json.loads(read("/readyz"))
    if health.get("ok") is not True or health.get("hosted") is not False:
        raise ValueError("Local inference is unavailable or hosted inference is enabled.")
    cities = json.loads(read("/api/live/cities"))["cities"]
    profile = json.loads(read("/api/me"))
    release = "V6" if profile.get("officeMode") == "test" else "V4"
    if (ROOT / ".env.office").exists() and release != "V6":
        raise ValueError("V6 configuration exists. Run python3 office.py to activate it.")
    if release == "V6":
        cinema = health.get("cinema", {})
        if profile.get("version") != 6 or cinema.get("version") != 6:
            raise ValueError("The web and planner must both run V6. Rebuild with python3 office.py.")
        for component in ("indexInitialized", "encoderLoaded", "redis"):
            if not cinema.get(component):
                raise ValueError(f"AI dependency failed ({component}). Check sh lab logs --tail=50 planner library cache.")
        print("PASS  Cinema agent V6, MiniLM loaded, pgvector initialized, Redis connected.")
        for url, name in [("/tickets/check", "ticket.html"), ("/ticket.mjs", "ticket.mjs"),
                          ("/ticket.css", "ticket.css"), ("/checkout.mjs", "checkout.mjs")]:
            if read(url) != (ROOT / "web" / name).read_bytes():
                raise ValueError(f"Running {name} differs from the ticket update. Run python3 office.py.")
        print("PASS  Ticket page and checkout match this version.")
    print(f"PASS  Triploom {release}  |  {health['model']} (local)  |  {len(cities)} city choices")
    try:
        data = json.loads(read("/api/live/films?city=chennai"))
        print(f"District · {len(data['films'])} films in Chennai · retrieved {data['fetchedAt']}")
    except (OSError, ValueError, KeyError):
        print("Local app is ready. Live listings could not be verified. Check connectivity and refresh.")
    print(f"Open {URL}")


def check_docker():
    if not shutil.which("docker"):
        raise SystemExit("Install and open Docker Desktop, then retry.")
    run("docker", "info", "--format", "{{.ServerVersion}}", capture=True)
    version = run("docker", "compose", "version", "--short", capture=True)
    numbers = re.match(r"v?(\d+)\.(\d+)\.(\d+)", version)
    if not numbers or tuple(map(int, numbers.groups())) < (2, 24, 4):
        raise SystemExit("Update Docker Desktop to get Compose 2.24.4+.")
    directories = run("docker", "ps", "-a", "--filter", f"label=com.docker.compose.project={PROJECT}",
                      "--format", '{{.Label "com.docker.compose.project.working_dir"}}', capture=True)
    for directory in directories.splitlines():
        if directory and Path(directory).resolve() != ROOT:
            raise SystemExit(f"V4 already has containers in {directory}. Keep that folder and its .env. "
                             "To check a running V4, use python3 start.py --check.")
    volumes = run("docker", "volume", "ls", "-q", capture=True).splitlines()
    if PROJECT + "_pgdata" in volumes and not (ROOT / ".env").is_file():
        raise SystemExit("Existing V4 database found. Restore the matching V4 .env privately before startup.")
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", PORT))
        except OSError:
            bound = run("docker", "ps", "--filter", f"label=com.docker.compose.project={PROJECT}",
                        "--filter", "label=com.docker.compose.service=web", "--format", "{{.Ports}}",
                        capture=True)
            if f":{PORT}->8080/" not in bound:
                raise SystemExit(f"Port {PORT} is in use. Try python3 start.py --check or "
                                 "TRIPLOOM_AI_PORT=8095 python3 start.py.")


def reuse_weights():
    target = ROOT / "models/qwen.gguf"
    if target.exists():
        return
    for directory in ("DevOps/triploom-local", "Downloads/TripLoom-AI", "Downloads/triploom", "DevOps/triploom-app", "DevOps/triploom-v3"):
        original = Path.home() / directory / "models/qwen.gguf"
        if original.is_file() and original.stat().st_size == 986048768:
            target.parent.mkdir(exist_ok=True)
            print("Reusing your existing Qwen weights. Setup will verify the checksum.", flush=True)
            shutil.copyfile(original, target)
            return


def start():
    # A matching running lab can be reused without changing credentials.
    try:
        check()
        return
    except (OSError, ValueError, KeyError):
        pass
    check_docker()
    options = (ROOT / ".env").read_text().splitlines() if (ROOT / ".env").exists() else []
    if "AI_PROVIDER=openai" in options or os.getenv("AI_PROVIDER", "local") != "local":
        raise SystemExit("This launcher is for local inference. Check AI_PROVIDER in your environment and .env.")
    large = "LOCAL_FILE=qwen7b.gguf" in options
    if not large:
        reuse_weights()
    run(sys.executable, "setup.py", *(["--large"] if large else []))
    run("sh", "lab", "up", "--build", "--wait")
    run("sh", "lab", "ps")
    for attempt in range(10):
        try:
            check()
            return
        except OSError:
            if attempt == 9:
                raise
            time.sleep(2)


if __name__ == "__main__":
    if not 1 <= PORT <= 65535:
        raise SystemExit("TRIPLOOM_AI_PORT must be between 1 and 65535.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check the running app without changing anything")
    args = parser.parse_args()
    try:
        check() if args.check else start()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        print(f"Startup check failed. {error}", file=sys.stderr)
        print("Check Docker Desktop, then run sh lab ps -a and sh lab logs --tail=30 web planner catalog.",
              file=sys.stderr)
        sys.exit(1)
