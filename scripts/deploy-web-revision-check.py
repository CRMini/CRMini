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


def healthy_revision(details, image):
    revision = details["properties"]
    containers = revision["template"]["containers"]
    return (
        len(containers) == 1
        and containers[0]["image"] == image
        and revision.get("active") is True
        and revision.get("healthState") == "Healthy"
        and revision.get("runningState") in ("Running", "RunningAtMaxScale")
    )


if __name__ == "__main__":
    if "DETAILS" in os.environ:
        raise SystemExit(
            0 if healthy_revision(json.loads(os.environ["DETAILS"]), os.environ["IMAGE"]) else 1
        )
    print(ready_revision(json.loads(os.environ["APP_JSON"])) or "")
