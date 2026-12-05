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

    # Langfuse Cloud n'accepte plus l'ingestion v3 depuis le 19 nov. 2026 : traces en OpenTelemetry (OTLP/HTTP JSON)
    # sur /api/public/otel/v1/traces, scores sur /api/public/scores.
    def _post(self, path, payload):
        auth = base64.b64encode(("%s:%s" % (os.environ["LANGFUSE_PUBLIC_KEY"],
                                            os.environ["LANGFUSE_SECRET_KEY"])).encode()).decode()
        req = urllib.request.Request(os.environ["LANGFUSE_HOST"].rstrip("/") + path,
                                     data=json.dumps(payload, default=str).encode("utf-8"), method="POST")
        req.add_header("Content-Type", "application/json")
        req.add_header("Authorization", "Basic " + auth)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.status, None
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode("utf-8", "replace")[:300]
        except (urllib.error.URLError, OSError) as exc:
            return 0, str(getattr(exc, "reason", exc))

    def otlp(self):
        def attr(k, v):
            if isinstance(v, bool):
                return {"key": k, "value": {"boolValue": v}}
            if isinstance(v, int):
                return {"key": k, "value": {"intValue": str(v)}}
            if isinstance(v, float):
                return {"key": k, "value": {"doubleValue": v}}
            if not isinstance(v, str):
                v = json.dumps(v, ensure_ascii=False, default=str)
            return {"key": k, "value": {"stringValue": v}}

        ns = lambda t: str(int(t * 1e9))
        sid = lambda h: h[:16]
        start = min([s["start"] for s in self.spans] or [time.time()])
        end = max([s.get("end", s["start"]) for s in self.spans] or [time.time()])
        root_id = uuid.uuid4().hex[:16]
        spans = [{"traceId": self.trace_id, "spanId": root_id, "name": self.name, "kind": 1,
                  "startTimeUnixNano": ns(start), "endTimeUnixNano": ns(end),
                  "attributes": [attr("langfuse.trace.name", self.name),
                                 attr("langfuse.trace.input", redact(self.trace_input)),
                                 attr("langfuse.trace.output", redact(self.trace_output)),
                                 attr("langfuse.observation.type", "agent")]}]
        for s in self.spans:
            kind = s["kind"]
            otype = {"generation": "generation", "guardrail": "guardrail", "tool": "tool"}.get(kind, "span")
            a = [attr("langfuse.observation.type", otype),
                 attr("langfuse.observation.input", s["input"]),
                 attr("langfuse.observation.output", s.get("output")),
                 attr("langfuse.observation.metadata", s["metadata"])]
            if kind == "guardrail":
                a.append(attr("langfuse.observation.level", "WARNING"))
            if kind == "generation":
                usage = s.get("usage") or {}
                a += [attr("gen_ai.request.model", s.get("model") or ""),
                      attr("langfuse.observation.model.name", s.get("model") or ""),
                      attr("gen_ai.usage.input_tokens", int(usage.get("prompt_tokens") or 0)),
                      attr("gen_ai.usage.output_tokens", int(usage.get("completion_tokens") or 0)),
                      attr("langfuse.observation.usage_details",
                           {"input": int(usage.get("prompt_tokens") or 0),
                            "output": int(usage.get("completion_tokens") or 0)}),
                      attr("langfuse.observation.cost_details", s.get("cost_details") or {})]
            spans.append({"traceId": self.trace_id, "spanId": sid(s["id"]),
                          "parentSpanId": sid(s["parent"]) if s["parent"] else root_id,
                          "name": s["name"], "kind": 1, "startTimeUnixNano": ns(s["start"]),
                          "endTimeUnixNano": ns(s.get("end", s["start"])), "attributes": a})
        return {"resourceSpans": [{"resource": {"attributes": [attr("service.name", "amont")]},
                                   "scopeSpans": [{"scope": {"name": "amont"}, "spans": spans}]}]}

    def flush(self):
        payload = self.otlp()
        n = len(payload["resourceSpans"][0]["scopeSpans"][0]["spans"])
        status, err = self._post("/api/public/otel/v1/traces", payload)
        errors = [] if 200 <= status < 300 else [{"endpoint": "otel", "status": status, "error": err}]
        for sc in self.scores:
            st, er = self._post("/api/public/scores", {"traceId": self.trace_id, "name": sc["name"],
                                                        "value": sc["value"], "comment": sc["comment"],
                                                        "dataType": "NUMERIC"})
            if not 200 <= st < 300:
                errors.append({"endpoint": "scores", "status": st, "error": er})
        return {"sent": n if not errors or errors[0]["endpoint"] != "otel" else 0, "scores": len(self.scores),
                "mode": "langfuse-otel", "errors": errors[:3]}


def get_tracer(name="amont"):
    keys = all(os.environ.get(k) for k in ("LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "LANGFUSE_HOST"))
    return HttpLangfuseTracer(name) if keys else NoopTracer(name)
