-- Records every failure the background paths hit, and how many of those were
-- actually pushed to the operator.
--
-- Two jobs in one table:
--   1. a durable error log, since ctx.waitUntil swallows rejections and
--      console output is only visible while someone is tailing;
--   2. the rate-limit source — LINE's free plan allows only 200 push
--      messages a month, so a systematic failure (the Anthropic API being
--      down, say) must not be able to burn the whole quota on alerts.
CREATE TABLE error_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  context TEXT NOT NULL,
  message TEXT NOT NULL,
  -- 1 only when a LINE push was actually sent for this row.
  notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_error_notifications_created ON error_notifications(created_at);
