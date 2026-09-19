export interface LineTextMessage {
  type: "text";
  id: string;
  text: string;
}

export type LineEventSource = { type: "user"; userId: string } | { type: "group" | "room" };

export interface LineMessageEvent {
  type: "message";
  message: LineTextMessage | { type: string };
  webhookEventId: string;
  replyToken: string;
  source: LineEventSource;
  timestamp: number;
}

export interface LineFollowEvent {
  type: "follow";
  webhookEventId: string;
  replyToken: string;
  source: LineEventSource;
  timestamp: number;
}

/** Sent when the user blocks the bot or deletes the chat. There is no
 * replyToken — nothing can be sent back. */
export interface LineUnfollowEvent {
  type: "unfollow";
  webhookEventId: string;
  source: LineEventSource;
  timestamp: number;
}

export interface LineWebhookBody {
  destination: string;
  events: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function getWebhookEventId(event: unknown): string | null {
  if (isRecord(event) && typeof event.webhookEventId === "string") return event.webhookEventId;
  return null;
}

export function isMessageEvent(event: unknown): event is LineMessageEvent {
  return isRecord(event) && event.type === "message" && isRecord(event.message);
}

export function isFollowEvent(event: unknown): event is LineFollowEvent {
  return isRecord(event) && event.type === "follow";
}

export function isUnfollowEvent(event: unknown): event is LineUnfollowEvent {
  return isRecord(event) && event.type === "unfollow";
}

export function isTextMessageEvent(
  event: LineMessageEvent
): event is LineMessageEvent & { message: LineTextMessage } {
  return event.message.type === "text";
}

export function isFromUser(
  source: LineEventSource
): source is { type: "user"; userId: string } {
  return source.type === "user";
}
