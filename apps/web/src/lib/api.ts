const API_URL = "/api";
const TOKEN_KEY = "task_management_token";
const metadataReads = new Map<string, { token: string; request: Promise<unknown>; expires: number }>();

export function profileImageUrl(path: string) {
  if (!path) return "";
  // Uploaded avatar paths are served by the same API proxy as JSON requests.
  return path;
}

export function uploadProfilePhoto(file: File) {
  return apiRequest<{ data: { avatar_url: string } }>("/profile/avatar", {
    method: "POST", headers: { "Content-Type": file.type }, body: file,
  });
}

export function getAuthToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
  metadataReads.clear();
}

export function clearAuthToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  metadataReads.clear();
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getAuthToken();
  const changesMetadata = !["GET", "HEAD"].includes((options.method ?? "GET").toUpperCase())
    && /^\/(boards|workflow)(\/|\?|$)/.test(path);
  if (changesMetadata) metadataReads.clear();

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  const data = await response.json().catch(() => {
    options.signal?.throwIfAborted();
    return {};
  });

  if (!response.ok) {
    throw new Error(data?.message || `Request failed with status ${response.status}`);
  }

  if (changesMetadata) metadataReads.clear();

  return data as T;
}

export async function apiBlobRequest(path: string): Promise<Blob> {
  const token = getAuthToken();
  const headers = new Headers();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: "GET",
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      data?.message || `Request failed with status ${response.status}`,
    );
  }

  return response.blob();
}

function workspaceRead(path: string) {
  return apiRequest(path, { signal: AbortSignal.timeout(20000) });
}

// Share just the board metadata from a recent dashboard visit. Task reads stay fresh.
function readMetadata(path: string, reuse = false) {
  const token = getAuthToken();
  const previous = metadataReads.get(path);
  if (reuse && token && previous?.token === token && Date.now() < previous.expires) {
    return previous.request;
  }
  const request = workspaceRead(path);
  if (!token) return request;

  const entry = { token, request, expires: Infinity };
  metadataReads.set(path, entry);
  void request.then(() => {
    entry.expires = Date.now() + 10_000;
  }, () => {
    if (metadataReads.get(path) === entry) metadataReads.delete(path);
  });
  return request;
}

export const api = {
  login: (email: string, password: string) =>
    apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  requestPasswordReset: (email: string) =>
    apiRequest("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  verifyPasswordReset: (email: string, code: string) =>
    apiRequest("/auth/verify-reset-code", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    }),

  resetPassword: (reset_token: string, new_password: string) =>
    apiRequest("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ reset_token, new_password }),
    }),

  me: () => workspaceRead("/auth/profile"),
  teams: () => workspaceRead("/teams"),
  users: () => workspaceRead("/users"),
  boards: (reuse?: boolean) => readMetadata("/boards", reuse),
  tasks: () => workspaceRead("/tasks"),
  workflow: (reuse?: boolean) => readMetadata("/workflow", reuse),
  labels: () => apiRequest("/labels"),
  activity: () => apiRequest("/activity"),
};
