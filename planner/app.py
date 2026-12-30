import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import combinations, product
from urllib.request import urlopen

CATALOG = os.getenv("CATALOG_URL", "http://127.0.0.1:8082")
CITIES = ("kyoto", "paris", "rome")
KEYWORDS = {
    "food": r"food\w*|eat|dining|cuisine|snacks|lunch|restaurants?",
    "culture": r"culture|art|museums?|temples?|history|historic|architecture",
    "nature": r"nature|outdoors?|gardens?|parks?|green|walks?",
    "balanced": r"balanced|mix|anything",
}


def preferences(data):
    text = data["message"]
    state = data.get("state", {})
    if not isinstance(text, str) or not isinstance(state, dict) or not 0 < len(text.strip()) <= 500:
        raise ValueError
    text = text.lower()
    city = next((c for c in CITIES if re.search(r"\b"+c+r"\b", text)), None)
    interest = next((k for k, words in KEYWORDS.items() if re.search(r"\b("+words+r")\b", text)), None)
    days = re.search(r"\b(\d+|one|two|three)[ -]*days?\b", text)
    money = re.search(r"(?:\$|budget of |under |budget )\s*(\d+)|(\d+)\s*(?:usd|dollars)", text)
    cheap = re.search(r"\b(cheaper|free|save money)\b", text)
    if not any((city, interest, days, money, cheap)):
        return None
    duration = state.get("days", 2)
    if days:
        duration = {"one":1, "two":2, "three":3}.get(days[1], days[1])
    cap = state.get("budget", 60)
    if money:
        cap = money[1] or money[2]
    elif cheap:
        cap = 0 if cheap[1] == "free" else int(cap) // 2
    city = city or state.get("city")
    interest = interest or state.get("interest", "balanced")
    if city is None:
        return None
    if city not in CITIES or interest not in KEYWORDS or not 1 <= int(duration) <= 3 or not 0 <= int(cap) <= 99999:
        raise ValueError
    return dict(city=city, days=int(duration), budget=int(cap), interest=interest)


def plan(state):
    with urlopen(CATALOG + "/cities/" + state["city"], timeout=2) as response:
        areas = json.load(response)
    # Search all neighborhood combinations. Each day stays in one area.
    choices = [[(area, pair) for pair in combinations(stops, 2)] for area, stops in areas.items()]
    best = None
    for subset in combinations(choices, state["days"]):
        for route in product(*subset):
            stops = [item for _, pair in route for item in pair]
            cost = sum(price for _, _, price in stops)
            if cost > state["budget"]:
                continue
            tags = [tag for _, tag, _ in stops]
            relevance = tags.count(state["interest"])
            variety = sum(pair[0][1] != pair[1][1] for _, pair in route)
            featured = sum(price > 0 for _, _, price in stops)
            score = (relevance, variety, len(set(tags)), featured, -cost)
            if best is None or score > best[0]:
                best = score, cost, route
    _, cost, route = best
    return dict(state=state, total=cost, route=route)


class Handler(BaseHTTPRequestHandler):
    def send(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/healthz":
            return self.send(200, {"ok": True})
        if self.path == "/readyz":
            try:
                with urlopen(CATALOG + "/healthz", timeout=1):
                    return self.send(200, {"ok": True})
            except OSError:
                return self.send(503, {"ok": False})
        self.send(404, {})

    def do_POST(self):
        if self.path != "/plan":
            return self.send(404, {})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 4096:
                raise ValueError
            state = preferences(json.loads(self.rfile.read(size)))
        except (KeyError, ValueError, TypeError, AttributeError, OverflowError, RecursionError):
            return self.send(400, {"error": "Choose 1–3 days and a whole dollar activity budget from $0 to $99,999."})
        if not state:
            return self.send(422, {"error": "Try Kyoto, Paris or Rome. Include 1–3 days, a USD budget and food, culture or nature."})
        try:
            self.send(200, plan(state))
        except OSError:
            self.send(503, {"error": "The destination catalog is unavailable. Please retry."})


if __name__ == "__main__":
    ThreadingHTTPServer((os.getenv("HOST","127.0.0.1"),8081), Handler).serve_forever()
