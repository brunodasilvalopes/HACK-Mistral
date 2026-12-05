"""`amont accept-j1` : l'acceptation du J1 en une commande.

Tant que les blocages humains ne sont pas levés (timestral non approuvé, ClickHouse absent), la commande le dit
(BLOQUÉ / NON VÉRIFIÉ) et rend un code non nul ; elle n'invente rien. Dès qu'ils le sont, `--run` enchaîne
init-db, load, deux prévisions, et vérifie chaque critère par SQL. Aucun secret n'est affiché (ni hôte, ni clé).
"""

import csv
import json
import os
import subprocess
from importlib.util import find_spec

from amont import ROOT, ch

TIMESTRAL = ("mistralai/timestral", "a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff")
VETTED = os.environ.get("AMONT_VETTED_TSV", os.path.expanduser("~/.config/amont/vetted.tsv"))
FILES = ("DEVELOPPEMENT.md", "README.md", "DECISIONS.md", "config/plants.csv", "data/outages.csv")
STATION = "05152000"
AS_OF, MODEL = "2023-08-20", "28M"


def vet_status(repo, sha, path=None):
    """Statut du registre vet-repo pour ce commit exact (la dernière ligne l'emporte) : approved, blocked, absent."""
    path = path or os.environ.get("AMONT_VETTED_TSV", VETTED)
    status = "absent"
    try:
        with open(path, newline="", encoding="utf-8") as f:
            for row in csv.reader(f, delimiter="\t"):
                if len(row) >= 7 and row[1] == repo and row[2] == sha:
                    status = row[6].strip()
    except OSError:
        return "registre illisible"
    return status


def timestral_installed():
    return find_spec("timestral") is not None


def _item(name, ok, detail, unblock=""):
    return {"item": name, "ok": bool(ok), "detail": detail, "unblock": "" if ok else unblock}


def preflight(vetted_path=None):
    repo, sha = TIMESTRAL
    st = vet_status(repo, sha, path=vetted_path)
    has_host = bool(os.environ.get("CLICKHOUSE_HOST", "").strip())
    ch_ok = ch.available()
    return [
        _item("timestral approuvé (registre vet-repo)", st == "approved", "statut : %s" % st,
              "Bruno relit les constats de vet-repo puis lance : vet-approve %s %s \"<justification>\"" % (repo, sha)),
        _item("timestral installé (commit épinglé)", timestral_installed(), "module timestral importable"
              if timestral_installed() else "module timestral absent",
              "après vet-approve : installer timestral au commit %s (torch CPU, numpy, safetensors)" % sha[:7]),
        _item("ClickHouse joignable", ch_ok,
              "ping OK" if ch_ok else ("CLICKHOUSE_HOST défini mais /ping sans réponse" if has_host
                                       else "CLICKHOUSE_HOST non défini"),
              "il faut l'un des trois : identifiants du cluster du hackathon (CLICKHOUSE_HOST/USER/PASSWORD), "
              "ajout de l'utilisateur au groupe docker sur vps-ts, ou image ClickHouse passée par vet-repo + accord"),
    ]


def _rows(sql):
    return [json.loads(l) for l in ch.query(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]


def river_check(rows):
    years = {int(r["y"]): int(r["n"]) for r in rows}
    ok = all(years.get(y, 0) >= 90 for y in (2022, 2023))
    return _item("river_temp_daily ≥ 90 jours juin–sept. 2022 et 2023 (%s)" % STATION, ok,
                 "jours d'été par année : %s" % years)


def weather_check(rows):
    leads = {int(r["lead_days"]): int(r["n"]) for r in rows}
    ok = sorted(leads) == list(range(1, 8)) and all(800 <= n <= 900 for n in leads.values())
    return _item("weather_forecast lead_days 1 à 7 sur ≈ 860 jours", ok, "jours par lead_days : %s" % leads)


def provenance_check(rows):
    n = int(rows[0]["n"]) if rows else 0
    return _item("provenance ≥ 2 lignes avec licence", n >= 2, "%d ligne(s) avec licence" % n)


def forecast_check(counts):
    """counts : lignes du jour avant, après la 1re et après la 2e prévision (attendu : +10 puis +10)."""
    ok = len(counts) == 3 and counts[1] - counts[0] == 10 and counts[2] - counts[1] == 10
    return _item("forecasts : 10 lignes (28M, created_at du jour) puis 20 après relance", ok,
                 "lignes du jour : %s" % " → ".join(str(c) for c in counts))


def ss_check(text):
    """Sortie de `ss -ltn` sur vps-ts : 8123 et 9000 écoutent, et seulement sur 127.0.0.1."""
    found = {"8123": [], "9000": []}
    for line in (text or "").splitlines():
        parts = line.split()
        if len(parts) < 4 or parts[0] != "LISTEN":
            continue
        addr, _, port = parts[3].rpartition(":")
        if port in found:
            found[port].append(addr)
    ok = all(found[p] and all(a == "127.0.0.1" for a in found[p]) for p in found)
    return _item("vps-ts : 8123 et 9000 sur 127.0.0.1 seulement", ok, "écouteurs : %s" % found)


def files_check():
    missing = [f for f in FILES if not os.path.isfile(os.path.join(ROOT, f))]
    return _item("fichiers du socle présents", not missing, "manquants : %s" % missing if missing else
                 ", ".join(FILES))


def remote_ss(host):
    """`ss -ltn` sur l'hôte (ssh sans mot de passe) ; None si injoignable."""
    try:
        res = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", host, "ss", "-ltn"],
                             capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return res.stdout if res.returncode == 0 else None


def forecast_count():
    rows = _rows("SELECT count() AS n FROM amont.forecasts WHERE plant = 'golfech' AND issue_date = '%s' "
                 "AND model_size = '%s' AND toDate(created_at) = today()" % (AS_OF, MODEL))
    return int(rows[0]["n"]) if rows else 0


def db_checks():
    return [
        river_check(_rows("SELECT toYear(day) AS y, count() AS n FROM amont.river_temp_daily FINAL "
                          "WHERE plant = 'golfech' AND station_code = '%s' AND toMonth(day) BETWEEN 6 AND 9 "
                          "GROUP BY y ORDER BY y" % STATION)),
        weather_check(_rows("SELECT lead_days, uniqExact(valid_day) AS n FROM amont.weather_forecast FINAL "
                            "WHERE plant = 'golfech' GROUP BY lead_days ORDER BY lead_days")),
        provenance_check(_rows("SELECT count() AS n FROM amont.provenance FINAL WHERE license != ''")),
    ]
