"""Configure real email delivery and Razorpay TEST credentials on this machine."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import sys
import warnings
import start

config = start.ROOT / ".env.office"
EMAIL = r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}"


def prompt(label, pattern, private=False, default=""):
    while True:
        value = (getpass.getpass if private else input)(label + " ").strip() or default
        if re.fullmatch(pattern, value) and len(value) <= 254:
            return value
        print("Check the format and try again. Use test credentials only.")


def configure():
    if not sys.stdin.isatty():
        raise SystemExit("Open a private interactive terminal to configure the test profile.")
    warnings.simplefilter("error", getpass.GetPassWarning)
    print("No live charges. Use your own Resend account inbox and Razorpay TEST keys.")
    fields = {
        "BOX_LOGIN_EMAIL": prompt("Your Resend account email:", EMAIL).lower(),
        "BOX_OTP_FROM": prompt("Verified sender [press Enter for onboarding@resend.dev]:", EMAIL,
                               default="onboarding@resend.dev"),
        "BOX_RESEND_KEY": prompt("Resend sending API key (hidden):", r"re_[a-zA-Z0-9_-]+", True),
        "BOX_KEY_ID": prompt("Razorpay test key ID (hidden):", r"rzp_test_[A-Za-z0-9]+", True),
        "BOX_KEY_SECRET": prompt("Razorpay test key secret (hidden):", r"[A-Za-z0-9_-]{12,}", True),
        "LOGIN_OTP_SECRET": secrets.token_hex(32),
        "BOX_WEBHOOK_SECRET": secrets.token_hex(32)
    }
    tmp = config.with_name(".env.office." + secrets.token_hex(8))
    with os.fdopen(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as out:
        for key, value in fields.items():
            print(key + "='" + value + "'", file=out)
    os.replace(tmp, config)
    print("Saved .env.office privately. Do not share this file or docker compose config output.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--configure", action="store_true", help="Replace saved credentials and rotate OTP and webhook secrets")
    parser.add_argument("--check", action="store_true", help="Check the running test deployment only")
    args = parser.parse_args()
    os.chdir(start.ROOT)
    if not args.check:
        start.check_docker()
        if not config.exists() or args.configure:
            configure()
        if config.stat().st_mode & 0o077:
            raise SystemExit("Run chmod 600 .env.office before continuing.")
        options = Path(".env").read_text().splitlines() if Path(".env").exists() else []
        if "AI_PROVIDER=openai" in options or os.getenv("AI_PROVIDER", "local") != "local":
            raise SystemExit("The V5 local test profile requires local AI.")
        large = "LOCAL_FILE=qwen7b.gguf" in options
        if not large:
            start.reuse_weights()
        start.run(sys.executable, "setup.py", *(["--large"] if large else []))
        start.run("sh", "lab", "up", "--build", "--wait")
    profile = json.loads(start.read("/api/me"))
    if not profile.get("emailLogin") or profile.get("officeMode") != "test":
        raise SystemExit("Wrong profile. Run python3 office.py in the V5 folder.")
    start.check()
    print("Email OTP and Razorpay test mode configured. Verify delivery and checkout in your browser.")
