const LINE_API_BASE = "https://api.line.me/v2/bot";

interface LineTextMessagePayload {
  type: "text";
  text: string;
}

function chunkMessage(text: string, maxChars = 4500): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > 0) {
    chunks.push(remaining.slice(0, maxChars));
    remaining = remaining.slice(maxChars);
  }
  return chunks;
}

async function callLineApi(
  path: string,
  accessToken: string,
  body: unknown
): Promise<void> {
  const res = await fetch(`${LINE_API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`LINE API ${path} failed: ${res.status} ${text}`);
  }
}

/**
 * Reply API supports up to 5 messages per call. Long text (e.g. career
 * history / skills inventory output) is chunked under LINE's ~5000 char
 * per-message cap and truncated to 5 messages total, per plan §6.1.
 */
export async function replyText(
  accessToken: string,
  replyToken: string,
  texts: string[]
): Promise<void> {
  const messages: LineTextMessagePayload[] = texts
    .flatMap((t) => chunkMessage(t))
    .slice(0, 5)
    .map((text) => ({ type: "text", text }));
  await callLineApi("/message/reply", accessToken, { replyToken, messages });
}

export async function pushText(
  accessToken: string,
  toUserId: string,
  texts: string[]
): Promise<void> {
  const messages: LineTextMessagePayload[] = texts
    .flatMap((t) => chunkMessage(t))
    .slice(0, 5)
    .map((text) => ({ type: "text", text }));
  await callLineApi("/message/push", accessToken, { to: toUserId, messages });
}
