"""Valida os recursos existentes antes de qualquer alteração no deploy web."""

import json
import os
import sys


def main():
    job = json.loads(os.environ["JOB"])["properties"]
    containers = job["template"].get("containers", [])
    if (
        len(containers) != 1
        or containers[0].get("command") != ["node"]
        or containers[0].get("args") != ["database/postgresql/migrate.cjs"]
    ):
        sys.exit("::error::Job deve executar node database/postgresql/migrate.cjs em um único container")
    if job.get("configuration", {}).get("triggerType") != "Manual":
        sys.exit("::error::Job de migrations deve ser manual")
    registries = job.get("configuration", {}).get("registries") or []
    if registries and not any(r.get("server", "").lower() == "ghcr.io" for r in registries):
        sys.exit("::error::Job de migrations não tem acesso configurado ao GHCR")

    app = json.loads(os.environ["CONFIG"])["properties"]
    containers = app["template"]["containers"]
    if app["configuration"].get("activeRevisionsMode") != "Single":
        sys.exit("::error::O deploy exige activeRevisionsMode Single")
    if len(containers) != 1 or not any(
        probe.get("type", "").lower() == "readiness"
        for probe in containers[0].get("probes", [])
    ):
        sys.exit("::error::Configure readiness probe no único container")


if __name__ == "__main__":
    main()
