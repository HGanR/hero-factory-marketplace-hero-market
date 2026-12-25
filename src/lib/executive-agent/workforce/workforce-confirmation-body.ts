export const MAX_CONFIRMATION_BYTES = 700000;

export async function readWorkforceConfirmationBody(
  request: Request
): Promise<unknown> {
  const contentType =
    request.headers.get("content-type")
      ?.split(";")[0].trim().toLowerCase();

  if (
    contentType !== "application/json" ||
    !request.body
  ) {
    return null;
  }

  const declared =
    request.headers.get("content-length");

  if (declared !== null) {
    const size = Number(declared);

    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > MAX_CONFIRMATION_BYTES
    ) {
      return null;
    }
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", {
    fatal: true,
  });

  let size = 0;
  let body = "";

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > MAX_CONFIRMATION_BYTES) {
        await reader.cancel();
        return null;
      }

      body += decoder.decode(value, {
        stream: true,
      });
    }

    body += decoder.decode();

    return JSON.parse(body);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
