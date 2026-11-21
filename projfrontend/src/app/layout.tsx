import type { Metadata } from "next";
import { Suspense } from "react";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import "./dark-theme.css";
import { ThemeProvider } from "@/components/theme";
import { WorkspaceShell, Loading } from "@/components/workspace";
import { AuthProvider } from "@/components/auth";
export const metadata: Metadata = { title: { default: "Folio · Hotel data integration", template: "%s · Folio" }, description: "A local classroom workspace for integrating hotel reservations, housekeeping, and restaurant records.", icons: { icon: "/favicon.svg" } };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Suspense fallback={<Loading />}><ThemeProvider><AuthProvider><WorkspaceShell>{children}</WorkspaceShell></AuthProvider></ThemeProvider></Suspense></body></html>;
}
