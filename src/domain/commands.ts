import type Anthropic from "@anthropic-ai/sdk";
import { classifyIntent } from "../ai/prompts/classify";
import { generateCareerHistoryText, generateSkillsInventoryText } from "../ai/prompts/summarize";
import { answerPeriodQuestion } from "../ai/prompts/periodAnswer";
import { filterEntriesByPeriod, formatPeriodLabel } from "./entryPeriods";
import { listEntriesForUser } from "../db/repositories/entries";
import { getProfileName, upsertProfileName } from "../db/repositories/profiles";
import { setPendingAction } from "../db/repositories/users";
import { getProjectById } from "../db/repositories/projects";
import { resolveOpenSession } from "../db/repositories/sessions";
import { switchMainProject } from "./projects";
import { handleContinueConversation, isEndWord } from "./sessionMachine";
import { PROFILE_UPDATE_PROMPT } from "./onboarding";
import { DASHBOARD_WORDS } from "../config";
import type { UserRow } from "../types";

export function isDashboardRequest(message: string): boolean {
  const trimmed = message.trim();
  return DASHBOARD_WORDS.some((w) => trimmed === w || trimmed.startsWith(w));
}

export function dashboardReply(liffUrl: string): string[] {
  return [`こちらから記録の確認・編集ができます:\n${liffUrl}`];
}

/**
 * Dispatches a free-text message (pending_action is already known to be
 * null — onboarding/profile-update micro-flows are handled upstream). Runs
 * the end-word short-circuit before spending a classification call when a
 * session is actively mid-interview (plan §5.3 / §6). The dashboard-link
 * keyword check runs before classification too, same reasoning as end
 * words: a static match shouldn't cost a Claude call.
 */
export async function dispatchMessage(
  db: D1Database,
  client: Anthropic,
  user: UserRow,
  message: string,
  liffUrl: string
): Promise<string[]> {
  const openSession = await resolveOpenSession(db, user.line_user_id);

  if (openSession?.status === "active" && isEndWord(message)) {
    const reply = await handleContinueConversation(
      db,
      client,
      user.line_user_id,
      user.current_main_project_id,
      message
    );
    return [reply];
  }

  if (isDashboardRequest(message)) {
    return dashboardReply(liffUrl);
  }

  const mainProject = user.current_main_project_id
    ? await getProjectById(db, user.current_main_project_id)
    : null;

  const classification = await classifyIntent(client, {
    message,
    hasActiveSession: !!openSession,
    activeSessionPhase: openSession?.phase ?? null,
    currentMainProjectName: mainProject?.name ?? null,
    today: new Date().toISOString().slice(0, 10),
  });

  switch (classification.intent) {
    case "career_history_request": {
      const entries = await listEntriesForUser(db, user.line_user_id);
      const name = await getProfileName(db, user.line_user_id);
      return [await generateCareerHistoryText(client, entries, name)];
    }
    case "period_activity_question": {
      const { period_start, period_end } = classification.extracted;
      const entries = await listEntriesForUser(db, user.line_user_id);
      // No usable period means we can't narrow anything down — fall back to
      // the full history rather than answering about an arbitrary range.
      if (!period_start || !period_end) {
        const name = await getProfileName(db, user.line_user_id);
        return [await generateCareerHistoryText(client, entries, name)];
      }

      const label = formatPeriodLabel(period_start, period_end);
      const inPeriod = filterEntriesByPeriod(entries, period_start, period_end);
      if (inPeriod.length === 0) {
        return [`${label}の記録は見つかりませんでした。別の時期でしたら教えてください。`];
      }
      return [await answerPeriodQuestion(client, inPeriod, label, message)];
    }
    case "skills_inventory_request": {
      const entries = await listEntriesForUser(db, user.line_user_id);
      const name = await getProfileName(db, user.line_user_id);
      return [await generateSkillsInventoryText(client, entries, name)];
    }
    case "profile_update": {
      // .trim() so a whitespace-only extraction falls through to the
      // re-prompt below instead of saving a blank display_name.
      const newName = classification.extracted.new_profile_name?.trim();
      if (newName) {
        await upsertProfileName(db, user.line_user_id, newName);
        return [`お名前を「${newName}」に更新しました。`];
      }
      await setPendingAction(db, user.line_user_id, "awaiting_profile_name_update");
      return [PROFILE_UPDATE_PROMPT];
    }
    case "project_switch": {
      if (classification.extracted.new_project_name) {
        const project = await switchMainProject(
          db,
          user.line_user_id,
          classification.extracted.new_project_name
        );
        return [`メイン案件を「${project.name}」に切り替えました。`];
      }
      return ["どの案件に切り替えますか？案件名を教えてください。"];
    }
    case "continue_conversation":
    default: {
      const reply = await handleContinueConversation(
        db,
        client,
        user.line_user_id,
        user.current_main_project_id,
        message
      );
      return [reply];
    }
  }
}
