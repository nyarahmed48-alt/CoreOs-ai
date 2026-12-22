// The Capacitor Android app, and the web app on Netlify. Add your own domain with
// the ALLOWED_ORIGINS secret.
const BUILT_IN = ["https://localhost", "https://coreos-ai-chat.netlify.app"];

export function corsHeaders(origin: string | null, configured = ""): Record<string, string> {
  const allowed = [...BUILT_IN, ...configured.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean)];
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}
