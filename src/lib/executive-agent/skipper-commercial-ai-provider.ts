import "server-only";

import type { LlmMessage } from "@/lib/npc/llm";

/** The shared key is used only on the explicitly opted-in production deployment.
 * Never copy it into a second variable, log it, or accept it from a caller. */
function commercialApiKey(): string {
  const dedicated = process.env.SKIPPER_COMMERCIAL_AI_API_KEY?.trim();
  if (dedicated) return dedicated;
  return process.env.VERCEL_ENV === "production" &&
    process.env.SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY === "true"
    ? process.env.OPENAI_API_KEY?.trim() ?? ""
    : "";
}

export function isSkipperCommercialProviderConfigured(): boolean {
  return (
    process.env.SKIPPER_COMMERCIAL_AI_ENABLED === "true" &&
    process.env.SKIPPER_COMMERCIAL_AI_PRIVACY_REVIEWED === "true" &&
    Boolean(commercialApiKey()) &&
    /^[a-zA-Z0-9._-]{1,100}$/.test(
      process.env.SKIPPER_COMMERCIAL_AI_MODEL?.trim() ?? ""
    )
  );
}

export async function invokeSkipperCommercialAi(
  messages: LlmMessage[],
  parentSignal?: AbortSignal
): Promise<string | null> {
  if (!isSkipperCommercialProviderConfigured()) {
    throw new Error("Commercial AI provider unavailable.");
  }

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 16 ||
    messages.some(message =>
      !["system", "user", "assistant"].includes(message.role) ||
      typeof message.content !== "string"
    ) ||
    Buffer.byteLength(JSON.stringify(messages), "utf8") > 262144
  ) {
    throw new Error("Commercial AI input rejected.");
  }

  const apiKey =
    commercialApiKey();
  if (!apiKey) throw new Error("Commercial AI provider unavailable.");

  const model =
    process.env.SKIPPER_COMMERCIAL_AI_MODEL!.trim();

  const deadline = AbortSignal.timeout(25000);

  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  try {
    signal.throwIfAborted();

    const response = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          store: false,
          max_completion_tokens: 1800,
        }),
        cache: "no-store",
        redirect: "error",
        signal,
      }
    );

    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error("Provider request rejected.");
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;

    try {
      while (true) {
        signal.throwIfAborted();

        const { done, value } = await reader.read();

        if (done) break;

        size += value.byteLength;

        if (size > 131072) {
          await reader.cancel();
          throw new Error("Provider response exceeded limit.");
        }

        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    signal.throwIfAborted();

    const result = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );

    const choice = result?.choices?.[0];

    if (
      choice?.finish_reason !== "stop" ||
      choice?.message?.refusal ||
      typeof choice?.message?.content !== "string"
    ) {
      throw new Error("Commercial response incomplete.");
    }

    const content = choice.message.content.trim();

    if (
      !content ||
      content.length > 12000 ||
      content.includes(String.fromCharCode(0))
    ) {
      throw new Error("Commercial response invalid.");
    }

    return content;

  } catch {
    // Never include credentials, prompts, correspondence,
    // or raw provider responses in application errors.
    throw new Error("Commercial AI generation failed.");
  }
}
