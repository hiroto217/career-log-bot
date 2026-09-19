import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { getProfile, updateProfileFields } from "../src/db/repositories/profiles";

function parseStatements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

beforeAll(async () => {
  for (const statement of parseStatements(schema)) {
    await env.DB.prepare(statement).run();
  }
});

describe("profile document fields", () => {
  it("creates a profile row on first update and round-trips the saved fields", async () => {
    const userId = "U_profile_1";
    await getOrCreateUser(env.DB, userId);

    // No profiles row exists yet (LINE onboarding's name step wasn't reached).
    expect(await getProfile(env.DB, userId)).toBeNull();

    const updated = await updateProfileFields(env.DB, userId, {
      career_summary: "3年間、Webアプリ開発に従事。",
      skills_summary: "言語: TypeScript, Python",
    });
    expect(updated.career_summary).toBe("3年間、Webアプリ開発に従事。");
    expect(updated.skills_summary).toBe("言語: TypeScript, Python");
    expect(updated.self_pr).toBeNull();

    const partial = await updateProfileFields(env.DB, userId, { self_pr: "粘り強く取り組みます。" });
    expect(partial.self_pr).toBe("粘り強く取り組みます。");
    // Earlier fields must survive a partial update (dynamic SET, not a full overwrite).
    expect(partial.career_summary).toBe("3年間、Webアプリ開発に従事。");
  });

  it("saves the basic-info fields (education/certifications/company_name)", async () => {
    const userId = "U_profile_basic_info";
    await getOrCreateUser(env.DB, userId);

    const updated = await updateProfileFields(env.DB, userId, {
      education: "○○大学 工学部卒業",
      certifications: "基本情報技術者試験",
      company_name: "株式会社サンプル",
    });
    expect(updated.education).toBe("○○大学 工学部卒業");
    expect(updated.certifications).toBe("基本情報技術者試験");
    expect(updated.company_name).toBe("株式会社サンプル");
  });

  it("scopes updates to the owning user only", async () => {
    const userId = "U_profile_2";
    const otherUserId = "U_profile_3";
    await getOrCreateUser(env.DB, userId);
    await getOrCreateUser(env.DB, otherUserId);

    await updateProfileFields(env.DB, userId, { self_pr: "本人の自己PR" });
    await updateProfileFields(env.DB, otherUserId, { self_pr: "他人の自己PR" });

    const mine = await getProfile(env.DB, userId);
    const theirs = await getProfile(env.DB, otherUserId);
    expect(mine?.self_pr).toBe("本人の自己PR");
    expect(theirs?.self_pr).toBe("他人の自己PR");
  });
});
