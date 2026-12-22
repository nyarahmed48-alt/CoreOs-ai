import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isDemo = false; // true only in demo/supabase.ts
export const configured = Boolean(url && key);
export const supabase = createClient(url || "http://localhost:54321", key || "missing");
export const functionsUrl = `${(url || "http://localhost:54321").replace(/\/$/, "")}/functions/v1`;
export const publishableKey = key || "missing";
