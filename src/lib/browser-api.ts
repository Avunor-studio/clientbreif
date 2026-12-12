export async function api<T = Record<string, unknown>>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let result: Record<string, unknown> | null = null;
  if (text) {
    try {
      result = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!res.ok) throw new ApiError(`Request failed (${res.status}).`, res.status);
      throw new ApiError("Server returned an invalid JSON response.", res.status);
    }
  }
  if (!res.ok) {
    const message =
      result && typeof result.error === "string" && result.error
        ? result.error
        : `Request failed (${res.status}).`;
    throw new ApiError(message, res.status);
  }
  return (result ?? {}) as T;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
