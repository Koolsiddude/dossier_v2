#!/bin/sh
# The production container's command (E12-3): bring the database up to date,
# load the built-in themes, then serve. If a step fails, the container stops
# with a non-zero exit code, so CapRover and Docker don't switch over to it.
set -eu

# An SQLite file that isn't on a volume lives in the container itself, and
# the next upgrade, which replaces the container, deletes it.
case "${DATABASE_URL:-}" in
  file:*)
    db=$(printf '%s' "${DATABASE_URL#file:}" | sed 's/?.*//; s#//*#/#g')
    dir=$db
    while [ "$dir" != / ] && ! awk -v dir="$dir" '$5 == dir { found = 1 } END { exit !found }' /proc/self/mountinfo; do
      dir=$(dirname "$dir")
    done
    if [ "$dir" = / ]; then
      echo "WARNING: the SQLite database, $db, isn't on a volume, so it's deleted with this container, at the next upgrade at the latest. Mount a volume on its folder, e.g. docker run -v dossier-data:$(dirname "$db") ..." >&2
    fi
    ;;
esac

cd /app/tools
if [ "${DOSSIER_BLUE_GREEN:-}" = true ]; then
  test "${DOSSIER_AZURE_POSTGRES:-}" = true
  node --input-type=module -e '
    import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
    import { randomUUID } from "node:crypto";
    const root = process.env.DOSSIER_DATA_DIR;
    if (!readFileSync("/proc/self/mountinfo", "utf8").split("\n").some(line => line.split(" ")[4] === root)) {
      throw new Error("Dossier data volume is not mounted");
    }
    const probe = `${root}/.startup-${randomUUID()}`;
    writeFileSync(probe, "ok", { flag: "wx" });
    try {
      if (readFileSync(probe, "utf8") !== "ok") throw new Error("Data volume check failed");
    } finally {
      unlinkSync(probe);
    }
  '
fi
migrate() {
  if [ "${DOSSIER_AZURE_POSTGRES:-}" = true ]; then
    # Only the migration subprocess needs a URL containing a token. Keep the
    # seed and server URL passwordless so new connections use fresh tokens.
    DATABASE_URL=$(node --input-type=module -e '
      import { azureDatabaseUrl } from "./azure-postgres.mts";
      process.stdout.write(azureDatabaseUrl().href);
    ') || return 1
    export DATABASE_URL
    node --input-type=module -e '
      import { postgresToken } from "./azure-postgres.mts";
      import { spawnSync } from "node:child_process";
      const url = new URL(process.env.DATABASE_URL);
      url.password = await postgresToken();
      const command = process.env.DOSSIER_BLUE_GREEN === "true" ? "status" : "deploy";
      const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", command], {
        stdio: "inherit", env: { ...process.env, DATABASE_URL: url.href },
      });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    '
  else
    node node_modules/prisma/build/index.js migrate deploy
  fi
}
if ! migrate; then
  echo "Dossier didn't start: applying the database migrations failed (see the error above). See Troubleshooting in the wiki: https://github.com/AienTech/dossier/wiki/Troubleshooting" >&2
  exit 1
fi
if [ "${DOSSIER_BLUE_GREEN:-}" != true ] && ! node seed.mjs; then
  echo "Dossier didn't start: loading the built-in themes failed (see the error above)." >&2
  exit 1
fi

cd /app
exec node server.js
