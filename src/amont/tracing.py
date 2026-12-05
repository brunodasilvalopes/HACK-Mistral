"""Traçage Langfuse si le paquet est installé et les clés présentes ; sinon no-op déclaré (spans gardés en mémoire).

Les clés (LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY, LANGFUSE_HOST) ne sont jamais lues ici en clair ni loguées :
le SDK les prend dans l'environnement.
"""

import contextlib
import os
import time


class NoopTracer:
    enabled = False

    def __init__(self):
        self.spans = []

    @contextlib.contextmanager
    def span(self, name, kind="span", input=None, metadata=None):
        rec = {"name": name, "kind": kind, "input": input, "metadata": metadata or {}, "start": time.time()}
        self.spans.append(rec)
        try:
            yield rec
        finally:
            rec["end"] = time.time()

    def score(self, name, value, comment=None):
        self.spans.append({"name": "score:" + name, "kind": "score", "value": value})

    def flush(self):
        pass


class LangfuseTracer(NoopTracer):  # pragma: no cover - dépend du paquet tiers et des clés
    enabled = True

    def __init__(self, client):
        super().__init__()
        self.client = client

    @contextlib.contextmanager
    def span(self, name, kind="span", input=None, metadata=None):
        with self.client.start_as_current_observation(name=name, as_type=kind if kind != "span" else "span",
                                                      input=input, metadata=metadata) as obs:
            with super().span(name, kind, input, metadata) as rec:
                rec["obs"] = obs
                yield rec

    def score(self, name, value, comment=None):
        super().score(name, value, comment)
        self.client.score_current_trace(name=name, value=value, comment=comment)

    def flush(self):
        self.client.flush()


def get_tracer():
    keys = all(os.environ.get(k) for k in ("LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "LANGFUSE_HOST"))
    if not keys:
        return NoopTracer()
    try:
        from langfuse import get_client
    except ImportError:
        return NoopTracer()
    return LangfuseTracer(get_client())
