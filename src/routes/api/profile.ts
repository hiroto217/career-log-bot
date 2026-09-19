import { z } from "zod";
import type { Env } from "../../types";
import { getProfile, updateProfileFields } from "../../db/repositories/profiles";
import { listEntriesForUser } from "../../db/repositories/entries";
import { generateProfileDraft } from "../../ai/prompts/profileDrafts";
import { getClaudeClient } from "../../ai/claude";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function profileResponse(profile: {
  display_name: string | null;
  career_summary: string | null;
  skills_summary: string | null;
  self_pr: string | null;
  education: string | null;
  certifications: string | null;
  company_name: string | null;
}) {
  return {
    display_name: profile.display_name,
    career_summary: profile.career_summary,
    skills_summary: profile.skills_summary,
    self_pr: profile.self_pr,
    education: profile.education,
    certifications: profile.certifications,
    company_name: profile.company_name,
  };
}

const ProfilePatchSchema = z.object({
  career_summary: z.string().nullable().optional(),
  skills_summary: z.string().nullable().optional(),
  self_pr: z.string().nullable().optional(),
  education: z.string().nullable().optional(),
  certifications: z.string().nullable().optional(),
  company_name: z.string().nullable().optional(),
});

export async function handleProfileRoute(
  request: Request,
  env: Env,
  url: URL,
  userId: string
): Promise<Response> {
  if (url.pathname === "/api/profile" && request.method === "GET") {
    const profile = await getProfile(env.DB, userId);
    return json(
      profileResponse(
        profile ?? {
          display_name: null,
          career_summary: null,
          skills_summary: null,
          self_pr: null,
          education: null,
          certifications: null,
          company_name: null,
        }
      )
    );
  }

  if (url.pathname === "/api/profile" && request.method === "PATCH") {
    const parsed = ProfilePatchSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    const updated = await updateProfileFields(env.DB, userId, parsed.data);
    return json(profileResponse(updated));
  }

  if (url.pathname === "/api/profile/draft" && request.method === "POST") {
    const [entries, profile] = await Promise.all([
      listEntriesForUser(env.DB, userId),
      getProfile(env.DB, userId),
    ]);
    const client = getClaudeClient(env);
    const draft = await generateProfileDraft(client, entries, profile?.display_name ?? null);
    return json(draft);
  }

  return json({ error: "not found" }, 404);
}
