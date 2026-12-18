import {
  parseAuthoritySnapshot,
  parseBoundAuthorityReceipt,
  type AuthoritySnapshot,
  type AuthorityMutation,
  type AuthorityReceipt
} from "./skipper-authority-panel-state";

const endpoint =
  "/api/admin/executive-agent/skipper/standing-authority";

const maxResponseBytes = 32768;
const maxResponseChunks = 4096;
const requestTimeoutMs = 15000;

export class AuthorityTransportError extends Error {
  constructor(
    public readonly code: string,
    public readonly outcome:
      "unavailable" | "rejected" | "uncertain"
  ) {
    super(code);
    this.name = "AuthorityTransportError";
  }
}

async function readResponse(
  response: Response,
  signal: AbortSignal,
  deadline: number
): Promise<unknown> {
  const contentType = (
    response.headers.get("content-type") ?? ""
  ).split(";")[0].trim().toLowerCase();

  if (
    contentType !== "application/json" ||
    !response.body
  ) {
    void response.body?.cancel().catch(() => {});
    throw new Error("INVALID_RESPONSE");
  }

  const reader = response.body.getReader();

  const decoder = new TextDecoder("utf-8", {
    fatal: true
  });

  const cancel = () => {
    void reader.cancel().catch(() => {});
  };

  signal.addEventListener(
    "abort", cancel, { once: true }
  );

  let bytes = 0;
  let chunks = 0;
  let text = "";
  let complete = false;

  function checkpoint() {
    signal.throwIfAborted();

    if (performance.now() >= deadline) {
      throw new Error("RESPONSE_DEADLINE_EXCEEDED");
    }
  }

  try {
    while (true) {
      checkpoint();

      const result = await reader.read();

      checkpoint();

      if (result.done) {
        complete = true;
        break;
      }

      bytes += result.value.byteLength;
      chunks++;

      if (
        bytes > maxResponseBytes ||
        chunks > maxResponseChunks
      ) {
        throw new Error("RESPONSE_LIMIT_EXCEEDED");
      }

      text += decoder.decode(result.value, {
        stream: true
      });
    }

    text += decoder.decode();

    checkpoint();

    return JSON.parse(text);

  } finally {
    signal.removeEventListener("abort", cancel);

    if (!complete) cancel();

    reader.releaseLock();
  }
}

async function request(
  method: "GET" | "POST",
  mutation?: AuthorityMutation,
  parentSignal?: AbortSignal
): Promise<unknown> {
  const outcome =
    method === "POST"
      ? "uncertain"
      : "unavailable";

  if (parentSignal?.aborted) {
    throw new AuthorityTransportError(
      "REQUEST_CANCELLED",
      method === "POST" ? "rejected" : "unavailable"
    );
  }

  const controller = new AbortController();
  const deadline = performance.now() + requestTimeoutMs;

  const cancel = () => controller.abort();

  parentSignal?.addEventListener(
    "abort", cancel, { once: true }
  );

  const timer = setTimeout(
    cancel, requestTimeoutMs
  );

  let removeAbortListener = () => {};

  const interrupted = new Promise<never>(
    (_, reject) => {
      const abort = () => reject(
        new AuthorityTransportError(
          "REQUEST_INTERRUPTED",
          outcome
        )
      );

      controller.signal.addEventListener(
        "abort", abort, { once: true }
      );

      removeAbortListener = () =>
        controller.signal.removeEventListener(
          "abort", abort
        );
    }
  );

  async function execute() {
    controller.signal.throwIfAborted();

    const response = await fetch(endpoint, {
      method,
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(method === "POST"
          ? { "Content-Type": "application/json" }
          : {})
      },
      ...(method === "POST"
        ? { body: JSON.stringify(mutation) }
        : {})
    });

    if (controller.signal.aborted) {
      void response.body?.cancel().catch(() => {});
      controller.signal.throwIfAborted();
    }

    const body = await readResponse(
      response,
      controller.signal,
      deadline
    );

    controller.signal.throwIfAborted();

    if (response.status !== 200) {
      const denial = body as {
        ok?: unknown;
        code?: unknown;
      } | null;

      if (
        method === "POST" &&
        response.status === 409 &&
        denial?.ok === false &&
        denial.code === "AUTHORITY_GENERATION_CONFLICT"
      ) {
        throw new AuthorityTransportError(
          "AUTHORITY_GENERATION_CONFLICT",
          "rejected"
        );
      }

      throw new AuthorityTransportError(
        "AUTHORITY_REQUEST_FAILED",
        outcome
      );
    }

    return body;
  }

  try {
    if (parentSignal?.aborted) cancel();

    return await Promise.race([
      execute(),
      interrupted
    ]);

  } catch (error) {
    if (error instanceof AuthorityTransportError) {
      throw error;
    }

    throw new AuthorityTransportError(
      "AUTHORITY_TRANSPORT_UNAVAILABLE",
      outcome
    );

  } finally {
    clearTimeout(timer);

    removeAbortListener();

    parentSignal?.removeEventListener(
      "abort", cancel
    );

    controller.abort();
  }
}

export async function fetchAuthoritySnapshot(
  signal?: AbortSignal
): Promise<AuthoritySnapshot> {
  const value = await request(
    "GET", undefined, signal
  );

  const snapshot = parseAuthoritySnapshot(value);

  if (!snapshot) {
    throw new AuthorityTransportError(
      "INVALID_AUTHORITY_SNAPSHOT",
      "unavailable"
    );
  }

  return snapshot;
}

export async function submitAuthorityMutation(
  mutation: AuthorityMutation,
  signal?: AbortSignal
): Promise<AuthorityReceipt> {
  const reviewed = { ...mutation };

  const value = await request(
    "POST", reviewed, signal
  );

  const receipt = parseBoundAuthorityReceipt(
    value,
    reviewed
  );

  if (!receipt) {
    throw new AuthorityTransportError(
      "INVALID_AUTHORITY_RECEIPT",
      "uncertain"
    );
  }

  return receipt;
}
