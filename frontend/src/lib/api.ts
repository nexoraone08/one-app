// Typed fetch layer over the FastAPI backend. Base is the relative "/api" prefix so the
// same code works in dev (Vite proxies /api → :8001) and behind a single origin in prod.
const BASE = "/api";
const COMPANY_KEY = "nexora.company";

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

// Clerk session token getter, registered once by <AuthBridge/> while rendering.
let tokenGetter: (() => Promise<string | null>) | null = null;
export function setTokenGetter(fn: (() => Promise<string | null>) | null): void {
  tokenGetter = fn;
}

export function getActiveCompany(): string | null {
  return localStorage.getItem(COMPANY_KEY);
}
export function setActiveCompany(id: string | null): void {
  if (id) localStorage.setItem(COMPANY_KEY, id);
  else localStorage.removeItem(COMPANY_KEY);
}

type JsonBody = unknown;

async function request<T>(method: string, path: string, body?: JsonBody): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = tokenGetter ? await tokenGetter() : null;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const company = getActiveCompany();
  if (company) headers["X-Company-Id"] = company;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new ApiError(res.status, errBody);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Human-readable message from an ApiError (FastAPI detail string or 422 list). */
export function errorMessage(err: unknown, fallback = "Não foi possível concluir a operação"): string {
  if (err instanceof ApiError) {
    const detail = (err.body as { detail?: unknown } | null)?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as { msg?: string; loc?: unknown[] };
      return `${first.msg ?? "Dados inválidos"}${first.loc ? ` (${first.loc.slice(1).join(".")})` : ""}`;
    }
  }
  return fallback;
}

/** Multipart POST (file uploads such as voice messages). The browser sets the boundary header. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const headers: Record<string, string> = {};
  const token = tokenGetter ? await tokenGetter() : null;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const company = getActiveCompany();
  if (company) headers["X-Company-Id"] = company;
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers, body: form });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (await res.json()) as T;
}

/** POST that consumes a `data: {...}` event stream (AI responses), calling onEvent per event. */
export async function apiStream(path: string, body: JsonBody, onEvent: (e: { delta?: string; error?: string; done?: boolean }) => void): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = tokenGetter ? await tokenGetter() : null;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const company = getActiveCompany();
  if (company) headers["X-Company-Id"] = company;
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok || !res.body) throw new ApiError(res.status, await res.json().catch(() => null));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const events = buf.split("\n\n");
    buf = events.pop() ?? "";
    for (const ev of events) if (ev.startsWith("data: ")) onEvent(JSON.parse(ev.slice(6)));
  }
}

export const apiGet = <T>(path: string) => request<T>("GET", path);
export const apiPost = <T>(path: string, body?: JsonBody) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: JsonBody) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: JsonBody) =>
  request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string) => request<T>("DELETE", path);
