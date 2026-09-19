import type Anthropic from "@anthropic-ai/sdk";
import type { Env, UserRow } from "../types";
import { listActiveUsers } from "../db/repositories/users";
import { resolveOpenSession } from "../db/repositories/sessions";
import { startFridaySession } from "../domain/sessionMachine";
import { pushText } from "../line/client";
import { getClaudeClient } from "../ai/claude";
import { notifyError } from "../domain/errorNotifier";

/** Starts one user's weekly session and pushes the opening question. */
export async function remindUser(env: Env, client: Anthropic, user: UserRow): Promise<void> {
  // Lazily abandon any stale session first (plan §5.5). If a session is
  // still genuinely open after that, the user is mid-conversation right
  // now — skip this week's push rather than starting a second session.
  const stillOpen = await resolveOpenSession(env.DB, user.line_user_id);
  if (stillOpen) return;

  const question = await startFridaySession(
    env.DB,
    client,
    user.line_user_id,
    user.current_main_project_id
  );
  await pushText(env.LINE_CHANNEL_ACCESS_TOKEN, user.line_user_id, [question]);
}

export type RemindUser = (env: Env, client: Anthropic, user: UserRow) => Promise<void>;

/**
 * `remind` is injectable so the per-user failure isolation below can be
 * tested without real Claude/LINE calls.
 */
export async function runWeeklyReminder(env: Env, remind: RemindUser = remindUser): Promise<void> {
  const users = await listActiveUsers(env.DB);
  const client = getClaudeClient(env);
  const failures: string[] = [];

  for (const user of users) {
    try {
      await remind(env, client, user);
    } catch (error) {
      // One user's failed Claude call or LINE push must not cost everyone
      // after them their weekly reminder.
      console.error(`weekly reminder failed for user ${user.line_user_id}:`, error);
      failures.push(`${user.line_user_id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Reported once for the whole run, not once per user: a shared outage
  // would otherwise send one push per account and eat the monthly quota.
  if (failures.length > 0) {
    await notifyError(
      env,
      "週次リマインダー",
      new Error(`${users.length}人中${failures.length}人に送信できませんでした\n${failures.join("\n")}`)
    );
  }
}
