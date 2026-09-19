import type { Env } from "../../types";
import { corsHeaders, withCorsHeaders } from "../../api/cors";
import { requireLineUser } from "../../api/auth";
import { handleEntriesRoute, handleProjectsRoute } from "./entries";
import { handleDocumentsRoute } from "./documents";
import { handleProfileRoute } from "./profile";
import { handleImportRoute } from "./import";
import { handleProjectDetailRoute, isProjectDetailPath } from "./projectDetail";
import { handleExportRoute } from "./exportData";
import { handleRestoreRoute } from "./restoreData";
import { handleAccountRoute } from "./account";

export async function handleApiRequest(
  request: Request,
  env: Env,
  _ctx: ExecutionContext
): Promise<Response> {
  const headers = corsHeaders(request.headers.get("Origin"), env);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const auth = await requireLineUser(request, env);
  if (!auth.ok) {
    return withCorsHeaders(auth.response, headers);
  }

  const url = new URL(request.url);
  let response: Response;

  if (url.pathname === "/api/entries" || /^\/api\/entries\/\d+$/.test(url.pathname)) {
    response = await handleEntriesRoute(request, env, url, auth.effectiveUserId);
  } else if (url.pathname === "/api/projects") {
    response = await handleProjectsRoute(request, env, auth.effectiveUserId);
  } else if (isProjectDetailPath(url.pathname)) {
    response = await handleProjectDetailRoute(request, env, url, auth.effectiveUserId);
  } else if (url.pathname === "/api/profile" || url.pathname === "/api/profile/draft") {
    response = await handleProfileRoute(request, env, url, auth.effectiveUserId);
  } else if (url.pathname === "/api/import/draft" || url.pathname === "/api/import/save") {
    response = await handleImportRoute(request, env, url, auth.effectiveUserId);
  } else if (url.pathname === "/api/account") {
    // Takes the real signed-in user, not the effective one — deletion must
    // never follow the demo view.
    response = await handleAccountRoute(request, env, auth.user, url);
  } else if (url.pathname === "/api/export") {
    response = await handleExportRoute(request, env, auth.effectiveUserId);
  } else if (url.pathname === "/api/restore") {
    response = await handleRestoreRoute(request, env, auth.effectiveUserId);
  } else if (url.pathname.startsWith("/api/documents/")) {
    response = await handleDocumentsRoute(request, env, url, auth.effectiveUserId);
  } else {
    response = new Response("not found", { status: 404 });
  }

  return withCorsHeaders(response, headers);
}
