"""Traçage Langfuse par l'API publique d'ingestion (HTTP, bibliothèque standard ; le SDK est DO_NOT_INSTALL).

Sans LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY / LANGFUSE_HOST : no-op déclaré (spans gardés en mémoire, même
structure). Les clés ne sont jamais écrites dans un span : `redact` remplace toute valeur secrète de l'environnement
dans les inputs, outputs et métadonnées avant l'envoi.
"""

import base64
import contextlib
import json
import os
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone

SECRET_VARS = ("MISTRAL_API_KEY", "LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "CLICKHOUSE_PASSWORD")


def redact(obj):
    secrets = [os.environ[k] for k in SECRET_VARS if os.environ.get(k)]
    text = json.dumps(obj, ensure_ascii=False, default=str)
    for s in secrets:
        text = text.replace(s, "[secret masqué]")
    return json.loads(text)


def _iso(ts):
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


class NoopTracer:
    enabled = False

    def __init__(self, name="amont", trace_id=None):
        self.name = name
        self.trace_id = trace_id or uuid.uuid4().hex
        self.spans = []
        self.scores = []
        self._stack = []
        self.trace_input = None
        self.trace_output = None

    @contextlib.contextmanager
    def span(self, name, kind="span", input=None, metadata=None):
        rec = {"id": uuid.uuid4().hex, "parent": self._stack[-1] if self._stack else None, "name": name,
               "kind": kind, "input": redact(input), "metadata": redact(metadata or {}), "start": time.time()}
        self.spans.append(rec)
        self._stack.append(rec["id"])
        try:
            yield rec
        finally:
            self._stack.pop()
            rec["end"] = time.time()
            if "output" in rec:
                rec["output"] = redact(rec["output"])

    def score(self, name, value, comment=None):
        self.scores.append({"name": name, "value": float(value), "comment": comment})

    def url(self):
        return None

    def events(self):
        now = _iso(time.time())
        ev = [{"id": uuid.uuid4().hex, "timestamp": now, "type": "trace-create",
               "body": {"id": self.trace_id, "name": self.name, "input": redact(self.trace_input),
                        "output": redact(self.trace_output)}}]
        for s in self.spans:
            body = {"id": s["id"], "traceId": self.trace_id, "name": s["name"], "startTime": _iso(s["start"]),
                    "endTime": _iso(s.get("end", s["start"])), "input": s["input"], "output": s.get("output"),
                    "metadata": s["metadata"]}
            if s["parent"]:
                body["parentObservationId"] = s["parent"]
            if s["kind"] == "generation":
                body["model"] = s.get("model")
                usage = s.get("usage") or {}
                body["usageDetails"] = {"input": int(usage.get("prompt_tokens") or 0),
                                        "output": int(usage.get("completion_tokens") or 0)}
                body["costDetails"] = s.get("cost_details") or {}
                ev.append({"id": uuid.uuid4().hex, "timestamp": now, "type": "generation-create", "body": body})
            else:
                if s["kind"] == "guardrail":
                    body["level"] = "WARNING"
                ev.append({"id": uuid.uuid4().hex, "timestamp": now, "type": "span-create", "body": body})
        for sc in self.scores:
            ev.append({"id": uuid.uuid4().hex, "timestamp": now, "type": "score-create",
                       "body": {"id": uuid.uuid4().hex, "traceId": self.trace_id, "name": sc["name"],
                                "value": sc["value"], "comment": sc["comment"], "dataType": "NUMERIC"}})
        return ev

    def flush(self):
        return {"sent": 0, "mode": "no-op (clés Langfuse absentes)"}


class HttpLangfuseTracer(NoopTracer):  # pragma: no cover - réseau et clés
    enabled = True

    def url(self):
        return "%s/trace/%s" % (os.environ["LANGFUSE_HOST"].rstrip("/"), self.trace_id)

    def flush(self):
        ev = self.events()
        auth = base64.b64encode(("%s:%s" % (os.environ["LANGFUSE_PUBLIC_KEY"],
                                            os.environ["LANGFUSE_SECRET_KEY"])).encode()).decode()
        req = urllib.request.Request(os.environ["LANGFUSE_HOST"].rstrip("/") + "/api/public/ingestion",
                                     data=json.dumps({"batch": ev}, default=str).encode("utf-8"), method="POST")
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", "Basic " + auth)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                out = json.loads(resp.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as exc:
            return {"sent": 0, "mode": "langfuse", "error": "HTTP %s" % exc.code}
        except (urllib.error.URLError, OSError) as exc:
            return {"sent": 0, "mode": "langfuse", "error": str(getattr(exc, "reason", exc))}
        errors = out.get("errors") or []
        return {"sent": len(ev) - len(errors), "mode": "langfuse", "errors": errors[:3]}


def get_tracer(name="amont"):
    keys = all(os.environ.get(k) for k in ("LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "LANGFUSE_HOST"))
    return HttpLangfuseTracer(name) if keys else NoopTracer(name)
