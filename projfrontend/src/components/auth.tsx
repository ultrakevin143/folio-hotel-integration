"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { api, setCsrfToken } from "@/lib/api";
import type { User } from "@/lib/types";
const Context = createContext<{ user: User | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void> }>({ user: null, loading: true, refresh: async () => {}, logout: async () => {} });
export function useAuth() { return useContext(Context); }
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null); const [loading, setLoading] = useState(true);
  const router = useRouter(); const pathname = usePathname();
  async function refresh() {
    try { const data = await api<{ user: User; csrfToken: string }>("/api/auth/me", { skipRedirect: true }); setUser(data.user); setCsrfToken(data.csrfToken); }
    catch { setUser(null); setCsrfToken(""); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (!loading && !user && !["/login", "/verify-email"].includes(pathname)) router.replace("/login"); }, [loading, user, pathname, router]);
  async function logout() {
    await api("/api/auth/logout", { method: "POST" }); setUser(null); setCsrfToken(""); router.replace("/login");
  }
  return <Context.Provider value={{ user, loading, refresh, logout }}>{children}</Context.Provider>;
}
