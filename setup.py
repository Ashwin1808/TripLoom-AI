"""One-time local bootstrap. Does not overwrite existing credentials."""
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import argparse
from urllib.request import urlopen

parser = argparse.ArgumentParser(description=__doc__)
modes = parser.add_mutually_exclusive_group()
modes.add_argument("--hosted", action="store_true", help="Prepare for OpenAI without local weights")
modes.add_argument("--large", action="store_true", help="Use the larger local Qwen2.5 7B model")
args = parser.parse_args()
os.chdir(Path(__file__).resolve().parent)
url = ("https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/"
       "9eadc66189c7641e1ddd226b8267a9119b2ce2d4/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf")
expected = "1adf0b11065d8ad2e8123ea110d1ec956dab4ab038eab665614adba04b6c3370"


if args.large:
    url = ("https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/"
           "8911e8a47f92bac19d6f5c64a2e2095bd2f7d031/Qwen2.5-7B-Instruct-Q4_K_M.gguf")
    expected = "65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423"


def valid(path):
    sha = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024*1024), b""):
            sha.update(block)
    return sha.hexdigest() == expected


if Path(".env").exists():
    print("Keeping existing .env and its model choice. See README.md for switching models.")
else:
    with open(os.open(".env", os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "w") as env:
        if not args.hosted:
            print("COMPOSE_PROFILES=local", file=env)
            if args.large:
                print("MODEL_SIZE=7B", file=env)
                print("LOCAL_FILE=qwen7b.gguf", file=env)
                print("MAX_INFLIGHT=1", file=env)
        else:
            print("AI_PROVIDER=openai", file=env)
        for name in ["POSTGRES_PASSWORD", "APP_PASSWORD", "INTERNAL_TOKEN"]:
            print(name + "=" + secrets.token_hex(32), file=env)
    print("Created private .env")
# Give monitoring and the isolated movie index independent credentials on upgrade.
existing = Path(".env").read_text().splitlines()
for key in ("METRICS_TOKEN","GRAFANA_PASSWORD","CINEMA_DB_PASSWORD"):
    if not any(line.startswith(key+"=") for line in existing):
        with open(".env","a") as env:
            print("\n"+key+"="+secrets.token_hex(32),file=env)
if not args.hosted:
    model = Path("models/qwen7b.gguf" if args.large else "models/qwen.gguf")
    model.parent.mkdir(exist_ok=True)
    if not model.exists() or not valid(model):
        print("Downloading Qwen2.5 Instruct", "7B (4.68 GB)" if args.large else "1.5B (986 MB)", flush=True)
        temp = model.with_suffix(".part")
        with urlopen(url, timeout=180) as source, temp.open("wb") as output:
            shutil.copyfileobj(source, output, 1024*1024)
        if not valid(temp):
            raise SystemExit("Model checksum mismatch. Rerun setup before starting.")
        temp.replace(model)
    model.chmod(0o644)
    print("Local model verified.")

# Optional public cinema artwork. Cache once for the local lab, including offline demos.
def cache_art():
    import json
    import re
    from concurrent.futures import ThreadPoolExecutor

    art = Path("web/art")
    sources = json.loads((art / "sources.json").read_text())

    def download(pair):
        name, url = pair
        if not re.fullmatch(r"Q\d+(-wide)?", name) or not url.startswith((
                "https://image.tmdb.org/t/p/", "https://images.metahub.space/")):
            return False
        target = art / (name + ".jpg")
        if target.is_file() or target.with_suffix('.webp').is_file():
            return True
        try:
            with urlopen(url, timeout=8) as response:
                image = response.read(3_000_001)
            if len(image) > 3_000_000:
                return False
            if image.startswith(b"RIFF") and image[8:12] == b"WEBP":
                target = target.with_suffix(".webp")
            elif not image.startswith(b"\xff\xd8\xff"):
                return False
            temp = target.with_suffix(".part")
            temp.write_bytes(image)
            temp.replace(target)
            return True
        except OSError:
            return False

    with ThreadPoolExecutor(6) as pool:
        saved = sum(pool.map(download, sources.items()))
    print(f"Cinema artwork cached: {saved}/{len(sources)}. Unavailable images use a fallback.")

if not os.environ.get("CI") and os.getenv("TRIPLOOM_ART") != "off":
    cache_art()
