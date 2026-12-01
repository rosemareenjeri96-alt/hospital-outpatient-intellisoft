import type { ApiErrorBody } from "../shared/types.ts";

export class ApiError extends Error {
  readonly fields: Record<string, string[]>;
  readonly requestId: string;

  constructor(error: ApiErrorBody["error"]) {
    super(error.message);
    this.fields = error.fields;
    this.requestId = error.requestId;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Cannot reach the service. Check your connection and try again.");
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (body && typeof body === "object" && "error" in body) {
      const error = body.error;
      if (error && typeof error === "object" && "message" in error && typeof error.message === "string"
        && "fields" in error && error.fields && typeof error.fields === "object"
        && "requestId" in error && typeof error.requestId === "string") {
        throw new ApiError(error as ApiErrorBody["error"]);
      }
    }
    throw new Error(`The service returned an unexpected response (${response.status}). Please try again.`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
