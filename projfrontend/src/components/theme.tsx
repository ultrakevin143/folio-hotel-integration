"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { Moon, Sun } from "@phosphor-icons/react";

type Theme = "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("folio-theme");
      const initial: Theme = saved === "dark" || saved === "light" ? saved : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      setTheme(initial);
      document.documentElement.dataset.theme = initial;
    } catch { document.documentElement.dataset.theme = "light"; }
    const sync = (event: StorageEvent) => {
      if (event.key === "folio-theme" && (event.newValue === "light" || event.newValue === "dark")) {
        setTheme(event.newValue);
        document.documentElement.dataset.theme = event.newValue;
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function toggle() {
    const next: Theme = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("folio-theme", next); } catch { /* The theme remains active for this page. */ }
  }
  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}
export function ThemeToggle() {
  const { theme, toggle } = useContext(ThemeContext);
  const target = theme === "light" ? "dark" : "light";
  return <button type="button" className="theme-toggle" onClick={toggle} aria-label={`Switch to ${target} mode`} title={`Switch to ${target} mode`}>
    {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}<span>{target === "dark" ? "Dark mode" : "Light mode"}</span>
  </button>;
}
