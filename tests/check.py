"""End-to-end contracts against a running stack."""
import json
import os
from urllib.request import urlopen
from urllib.error import HTTPError

base = os.getenv("BASE_URL", "http://127.0.0.1:8080")


def chat(message, state=None, expected=200):
    body = json.dumps(dict(message=message, state=state or {})).encode()
    try:
        response = urlopen(base+"/api/chat",body,timeout=5)
    except HTTPError as err:
        response = err
    with response:
        assert response.status == expected, response.status
        return json.load(response)


if __name__ == "__main__":
    assert json.load(urlopen(base+"/readyz"))["ok"]
    for city in ("kyoto","rome","paris"):
        for duration in range(1,4):
            for budget in (0,10,50):
                result = chat(f"{city} {duration} days food ${budget}")
                assert len(result["route"]) == duration
                stops = [stop for _,pair in result["route"] for stop in pair]
                assert len(set(stop[0] for stop in stops)) == 2 * duration
                assert sum(stop[2] for stop in stops) == result["total"] <= budget
                assert result["state"]["city"] == city
    updated = chat("make it 2 days",result["state"])
    assert updated["state"] == dict(city="paris",days=2,budget=50,interest="food")
    assert chat("make it free",updated["state"])["total"] == 0
    chat("Tokyo",expected=422)
    chat("Kyoto 4 days",expected=400)
    chat("Rome",{"days":[]},400)
    chat("x"*5000,expected=413)
    print("27 combinations, revisions and invalid requests passed")
