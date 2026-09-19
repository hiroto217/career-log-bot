import type { Env } from "../../types";
import { listEntriesForUser } from "../../db/repositories/entries";
import { listProjectsForUser } from "../../db/repositories/projects";
import { getProfile } from "../../db/repositories/profiles";

/** Bumped only if the shape changes incompatibly, so an old backup file can
 * still be identified (and migrated) by whatever reads it later. */
const EXPORT_FORMAT_VERSION = 1;

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Full data dump for the user to keep as a backup — everything needed to
 * rebuild their career history if the D1 database is lost. Interview
 * sessions and conversation turns are deliberately left out: they're
 * intermediate artefacts of how an entry was captured, not part of the
 * career record itself.
 */
export async function handleExportRoute(
  request: Request,
  env: Env,
  userId: string
): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("method not allowed", { status: 405 });
  }

  const [profile, projects, entries] = await Promise.all([
    getProfile(env.DB, userId),
    listProjectsForUser(env.DB, userId),
    listEntriesForUser(env.DB, userId),
  ]);

  const payload = {
    format_version: EXPORT_FORMAT_VERSION,
    exported_at: new Date().toISOString(),
    profile,
    projects,
    entries,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="career-log-backup-${dateStamp()}.json"`,
    },
  });
}
