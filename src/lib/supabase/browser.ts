"use client";
import { createBrowserClient } from "@supabase/ssr";

// Browser-side client, used only for large uploads that go straight to storage (the server caps request bodies at 4 MB).
// Storage rules decide who may upload; this adds no access of its own.
export const browserClient = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
