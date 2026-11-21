"use client";
import { useEffect, useState } from "react";

let csrfToken = "";
export function setCsrfToken(value: string) { csrfToken = value; }
export async function api<T>(path: string, init?: RequestInit & { skipRedirect?: boolean }): Promise<T> {
  const { skipRedirect, ...options } = init ?? {};
  const headers = new Headers(options.headers);
  if (options.method && !["GET", "HEAD"].includes(options.method.toUpperCase()) && csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(path, { cache: "no-store", credentials: "same-origin", ...options, headers });
  if (response.status === 401 && !skipRedirect && window.location.pathname !== "/login") window.location.assign("/login");
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    const message = process.env.NODE_ENV === "production"
      ? "The service is waking up or temporarily unavailable. Wait a moment, then try again."
      : "The API is unavailable. Start both applications with npm run dev, then retry.";
    throw new Error(message);
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "The request failed. Please try again.");
  return data;
}
export function useApi<T>(path: string | null, revision = 0) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null; loading: boolean }>({ path, data: null, error: null, loading: !!path });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ path, data, error: null, loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ path, data: null, error: error.message ?? "Could not load the report.", loading: false });
    });
    return () => controller.abort();
  }, [path, revision, retry]);
  const current = path && state.path === path ? state : { path, data: null, error: null, loading: !!path };
  return { ...current, refresh: () => { setState({ path, data: null, error: null, loading: !!path }); setRetry(v => v + 1); } };
}
