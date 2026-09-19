import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "../types";

export function getClaudeClient(env: Env): Anthropic {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}
