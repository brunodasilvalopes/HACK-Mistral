"""Petit client HTTP de la bibliothèque standard (aucune dépendance tierce)."""

import json
import time
import urllib.error
import urllib.request

USER_AGENT = "amont-hackathon/0.1 (+contact: projet Amont)"


def get_json(url, timeout=60, retries=3):
    last = None
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                body = resp.read()
            return json.loads(body.decode("utf-8")), body
        except (urllib.error.URLError, TimeoutError) as exc:  # pragma: no cover - réseau
            last = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("échec HTTP après %d essais : %s" % (retries, last))
