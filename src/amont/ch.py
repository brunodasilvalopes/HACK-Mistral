"""Client ClickHouse HTTP en bibliothèque standard. Secrets lus dans l'environnement, jamais affichés.

CLICKHOUSE_HOST (ex. http://127.0.0.1:18123 via le tunnel vers vps-ts), CLICKHOUSE_USER, CLICKHOUSE_PASSWORD.
"""

import json
import os
import urllib.error
import urllib.request
from urllib.parse import urlencode


class Unavailable(RuntimeError):
    """ClickHouse non configuré ou non joignable."""


def _host():
    return os.environ.get("CLICKHOUSE_HOST", "").rstrip("/")


def available(timeout=3):
    host = _host()
    if not host:
        return False
    try:
        with urllib.request.urlopen(host + "/ping", timeout=timeout) as resp:
            return resp.status == 200
    except (urllib.error.URLError, OSError, ValueError):
        return False


def _request(sql, data=None, params=None):
    host = _host()
    if not host:
        raise Unavailable("ClickHouse indisponible : CLICKHOUSE_HOST n'est pas défini (voir README, tunnel vers vps-ts)")
    q = dict(params or {})
    if data is None:
        body = sql.encode("utf-8")
    else:
        q["query"] = sql
        body = data
    req = urllib.request.Request(host + "/?" + urlencode(q), data=body, method="POST")
    req.add_header("X-ClickHouse-User", os.environ.get("CLICKHOUSE_USER", "default"))
    if os.environ.get("CLICKHOUSE_PASSWORD"):
        req.add_header("X-ClickHouse-Key", os.environ["CLICKHOUSE_PASSWORD"])
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            return resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise RuntimeError("ClickHouse : %s" % exc.read().decode("utf-8", "replace")[:500])
    except (urllib.error.URLError, OSError) as exc:
        raise Unavailable("ClickHouse non joignable (%s) : %s" % (host, getattr(exc, "reason", exc)))


def query(sql):
    return _request(sql)


def insert_rows(table, rows):
    if not rows:
        return 0
    data = "\n".join(json.dumps(r, default=str) for r in rows).encode("utf-8")
    _request("INSERT INTO %s FORMAT JSONEachRow" % table, data=data,
             params={"input_format_null_as_default": 1})
    return len(rows)


def query_json(sql, params=None, readonly=False):
    """SELECT … FORMAT JSON → liste de dicts. `params` : paramètres de requête ClickHouse ({name:Type})."""
    q = {"param_" + k: str(v) for k, v in (params or {}).items()}
    if readonly:
        q["readonly"] = 1
    host = _host()
    if not host:
        raise Unavailable("ClickHouse indisponible : CLICKHOUSE_HOST n'est pas défini")
    q["query"] = sql.rstrip().rstrip(";") + " FORMAT JSON"
    req = urllib.request.Request(host + "/?" + urlencode(q), data=b"", method="POST")
    req.add_header("X-ClickHouse-User", os.environ.get("CLICKHOUSE_USER", "default"))
    if os.environ.get("CLICKHOUSE_PASSWORD"):
        req.add_header("X-ClickHouse-Key", os.environ["CLICKHOUSE_PASSWORD"])
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            out = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise RuntimeError("ClickHouse : %s" % exc.read().decode("utf-8", "replace")[:500])
    except (urllib.error.URLError, OSError) as exc:
        raise Unavailable("ClickHouse non joignable (%s) : %s" % (host, getattr(exc, "reason", exc)))
    return json.loads(out)["data"]
