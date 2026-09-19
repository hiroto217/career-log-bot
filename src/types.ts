export interface Env {
  DB: D1Database;
  LINE_CHANNEL_SECRET: string;
  LINE_CHANNEL_ACCESS_TOKEN: string;
  ANTHROPIC_API_KEY: string;
  LIFF_CHANNEL_ID: string;
  ALLOWED_ORIGINS: string;
  LIFF_URL: string;
  /** 障害通知の宛先。未設定ならDBへの記録だけ行い、LINE通知はしない。 */
  ADMIN_LINE_USER_ID?: string;
}

export type SessionTrigger = "friday_reminder" | "adhoc";
export type EntrySource = SessionTrigger | "manual" | "imported";
export type SessionStatus = "active" | "awaiting_confirmation" | "completed" | "abandoned";
export type SessionPhase = "opening" | "followup" | "confirm";
export type ProjectKind = "main" | "spot" | "past";
export type TurnRole = "bot" | "user";
export type PendingAction =
  | "awaiting_profile_name"
  | "awaiting_main_project_name"
  | "awaiting_profile_name_update"
  | null;

export interface UserRow {
  line_user_id: string;
  status: "active" | "blocked";
  current_main_project_id: number | null;
  /** When set, the authenticated API reads/writes this account instead
   * (demo view). LINE and cron always ignore it. */
  view_as_user_id: string | null;
  pending_action: PendingAction;
  created_at: string;
  updated_at: string;
}

export interface ProfileRow {
  user_id: string;
  display_name: string | null;
  career_summary: string | null;
  skills_summary: string | null;
  self_pr: string | null;
  education: string | null;
  certifications: string | null;
  company_name: string | null;
  updated_at: string;
}

export interface ProjectRow {
  id: number;
  user_id: string;
  name: string;
  kind: ProjectKind;
  consolidated_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  id: number;
  user_id: string;
  trigger: SessionTrigger;
  status: SessionStatus;
  phase: SessionPhase;
  opening_index: number;
  turn_count: number;
  main_project_snapshot_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationTurnRow {
  id: number;
  session_id: number;
  turn_number: number;
  role: TurnRole;
  message: string;
  created_at: string;
}

export interface EntryRow {
  id: number;
  user_id: string;
  session_id: number | null;
  project_id: number;
  period_start: string | null;
  period_end: string | null;
  role: string | null;
  technologies: string | null;
  task_summary: string;
  achievements: string | null;
  process: string | null;
  include_in_document: boolean;
  source: EntrySource;
  created_at: string;
  updated_at: string;
}

export type Intent =
  | "career_history_request"
  | "skills_inventory_request"
  | "period_activity_question"
  | "profile_update"
  | "project_switch"
  | "continue_conversation";

export interface ClassifyResult {
  intent: Intent;
  extracted: {
    new_project_name: string | null;
    new_profile_name: string | null;
    /** Inclusive YYYY-MM bounds of the period a question asks about. */
    period_start: string | null;
    period_end: string | null;
  };
  is_affirmative: boolean | null;
}

export interface InterviewDecision {
  action: "ask_followup" | "confirm";
  message: string;
}

export type ProjectRef = { type: "main" } | { type: "spot"; name: string };

export interface ExtractedEntry {
  project: ProjectRef;
  period_start: string | null;
  period_end: string | null;
  role: string | null;
  technologies: string[];
  task_summary: string;
  achievements: string | null;
  process: string | null;
}
