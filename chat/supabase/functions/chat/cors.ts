// https://localhost is the origin of the Capacitor Android app.
const BUILT_IN = ["https://localhost"];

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
