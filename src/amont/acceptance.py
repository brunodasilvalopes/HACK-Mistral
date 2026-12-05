"""`amont accept-j1` : l'acceptation du J1 en une commande.

Tant que les blocages humains ne sont pas levés (timestral non approuvé, ClickHouse absent), la commande le dit
(BLOQUÉ / NON VÉRIFIÉ) et rend un code non nul ; elle n'invente rien. Dès qu'ils le sont, `--run` enchaîne
init-db, load, deux prévisions, et vérifie chaque critère par SQL. Aucun secret n'est affiché (ni hôte, ni clé).
"""

import csv
import json
import os
import re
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


RUNTIME_DEPS = ("torch", "numpy", "huggingface_hub", "safetensors")  # pyproject de timestral@a534bdb
COMPOSE = os.path.join(ROOT, "infra", "clickhouse", "compose.yaml")


def timestral_installed():
    return find_spec("timestral") is not None


def missing_runtime_deps():
    """Dépendances d'exécution de timestral absentes : chacune serait un téléchargement non vérifié."""
    return [m for m in RUNTIME_DEPS if find_spec(m) is None]


def compose_check(path=None):
    """Compose ClickHouse de vps-ts : image épinglée par digest, 8123 et 9000 publiés sur 127.0.0.1 seulement."""
    path = path or COMPOSE
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return _item("compose ClickHouse (digest, 127.0.0.1)", False, "fichier absent : %s" % path)
    images = re.findall(r"^\s*image:\s*(\S+)", text, re.M)
    pinned = bool(images) and all(re.search(r"@sha256:[0-9a-f]{64}$", i) for i in images)
    ports = [p.strip().strip("\"'") for p in re.findall(r"^\s*-\s*(\S*:\d+\S*)\s*$", text, re.M)]
    published = {p.rsplit(":", 1)[-1]: p for p in ports}
    loopback = all(p.startswith("127.0.0.1:") for p in ports)
    ok = pinned and loopback and "8123" in published
    return _item("compose ClickHouse (digest, 127.0.0.1)", ok,
                 "image épinglée : %s ; ports : %s" % ("oui" if pinned else "non", ", ".join(ports) or "aucun"))


def _item(name, ok, detail, unblock=""):
    return {"item": name, "ok": bool(ok), "detail": detail, "unblock": "" if ok else unblock}


def preflight(vetted_path=None):
    repo, sha = TIMESTRAL
    st = vet_status(repo, sha, path=vetted_path)
    has_host = bool(os.environ.get("CLICKHOUSE_HOST", "").strip())
    ch_ok = ch.available()
    installed = timestral_installed()
    missing = [] if installed else missing_runtime_deps()
    return [
        _item("timestral approuvé (registre vet-repo)", st == "approved", "statut : %s" % st,
              "Bruno relit les constats de vet-repo puis lance : vet-approve %s %s \"<justification>\"" % (repo, sha)),
        _item("timestral installé (commit épinglé)", installed, "module timestral importable" if installed
              else "module timestral absent ; dépendances absentes : %s" % (", ".join(missing) or "aucune"),
              ("le noyau confirme que l'accord de la ligne « approved » vient bien de Bruno (justification "
               "rédigée par l'équipe) ; %s ; puis installer timestral au commit %s"
               % ("chaque dépendance absente (%s) passe d'abord par vet-repo + accord" % ", ".join(missing)
                  if missing else "aucune dépendance à ajouter", sha)) if st == "approved" else
              "après vet-approve : installer timestral au commit %s (torch CPU, numpy, safetensors)" % sha),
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
    # 8123 doit écouter (ClickHouse en service) ; 9000 peut ne pas être publié (non exposé), sinon 127.0.0.1 seulement.
    ok = bool(found["8123"]) and all(a == "127.0.0.1" for p in found for a in found[p])
    return _item("vps-ts : 8123 (et 9000 s'il est publié) sur 127.0.0.1 seulement", ok, "écouteurs : %s" % found)


def p_exceed_check(query=None):
    """`amont_p_exceed` en SQL sur le vrai ClickHouse = `quantiles.p_exceed` en Python (q50 = 28 → 0,5)."""
    from amont import quantiles
    query = query or ch.query
    vals = [28.0 + (i - 10) * 0.5 for i in range(21)]
    thr = {"a": 28.0, "b": 10.0, "c": 40.0}
    sql = "SELECT " + ", ".join("amont_p_exceed(%s, %s, %s) AS %s" % (list(quantiles.LEVELS), vals, t, k)
                                for k, t in thr.items())
    rows = [json.loads(l) for l in query(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]
    got = {k: float(rows[0][k]) for k in thr} if rows else {}
    want = {k: quantiles.p_exceed(vals, t) for k, t in thr.items()}
    ok = bool(got) and all(abs(got[k] - want[k]) < 1e-9 for k in thr)
    return _item("amont_p_exceed en SQL = Python (q50 = 28 → P = 0,5)", ok, "SQL %s ; Python %s" % (got, want))


def files_check():
    missing = [f for f in FILES if not os.path.isfile(os.path.join(ROOT, f))]
    return _item("fichiers du socle présents", not missing, "manquants : %s" % missing if missing else
                 ", ".join(FILES))


def remote_ss(host):
    """`ss -ltn` sur l'hôte (ssh sans mot de passe) ; « local » : sur cette machine. None si injoignable."""
    cmd = ["ss", "-ltn"] if host == "local" else \
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", host, "ss", "-ltn"]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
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
        p_exceed_check(),
    ]
