"""Checks whether the deployed Container App revision is ready and receives traffic."""

import json
import os


def ready_revision(app):
    app = app.get("properties") or {}
    ready = app.get("latestReadyRevisionName")
    if not ready or ready != app.get("latestRevisionName"):
        return None

    configuration = app.get("configuration") or {}
    ingress = configuration.get("ingress") or {}
    traffic = ingress.get("traffic") or []
    if any(
        (entry.get("revisionName") == ready or entry.get("latestRevision") is True)
        and entry.get("weight") == 100
        for entry in traffic
        if isinstance(entry, dict)
    ):
        return ready
    return None


if __name__ == "__main__":
    print(ready_revision(json.loads(os.environ["APP_JSON"])) or "")
