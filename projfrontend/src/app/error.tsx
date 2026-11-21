"use client";
import { ErrorState } from "@/components/workspace";
export default function ErrorPage({ reset }: { reset: () => void }) { return <ErrorState message="This page could not be displayed. Retry to reopen the workspace." retry={reset} />; }
