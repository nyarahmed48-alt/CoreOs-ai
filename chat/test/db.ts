import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import type { ChatDb } from "../supabase/functions/chat/handler.ts";

export const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 20 });
export const sql = async (text: string, params: unknown[] = []) => (await pool.query(text, params)).rows;

/** The parts of a Supabase database our migration relies on, with its broad default grants. */
const SUPABASE_SHIM = `
  do $$ begin
    create role anon; create role authenticated; create role service_role bypassrls;
  exception when duplicate_object then null; end $$;
  drop schema if exists auth cascade; drop schema public cascade; create schema public; create schema auth;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;`;

export async function resetDb() {
  await sql(SUPABASE_SHIM);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) await sql(readFileSync(new URL(f, dir), "utf8"));
}

export async function newUser(consent = true): Promise<string> {
  const [{ id }] = await sql("insert into auth.users (email) values ('t@example.com') returning id");
  if (consent) await as(id, "select public.accept_ai_notice()");
  return id;
}

/** Runs SQL exactly as a signed-in user (or anon / service_role) would. */
export async function as(who: string | "anon" | "service_role", text: string, params: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const role = who === "anon" || who === "service_role" ? who : "authenticated";
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [role === "authenticated" ? who : ""]);
    await c.query(`set local role ${role}`);
    const r = await c.query(text, params);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

export const chatDb: ChatDb = {
  settings: async (model) => {
    const [r] = (await as("service_role", "select company_facts, coalesce(engine, '') engine from public.app_settings, public.model_limits where model = $1", [model])).rows;
    return { facts: r.company_facts, engine: r.engine };
  },
  begin: async (a) => (await as("service_role", "select public.begin_chat($1,$2,$3,$4,$5) r",
    [a.user, a.model, a.conversation, a.content, a.systemBytes])).rows[0].r,
  settle: async (a) => (await as("service_role", "select public.settle_chat($1,$2,$3,$4,$5) r",
    [a.request, a.cost, a.content, a.status, a.refund])).rows[0].r,
  correctCost: async (request, cost) => { await as("service_role", "select public.correct_chat_cost($1,$2)", [request, cost]); },
};

export const spend = async () => {
  const [r] = await sql("select coalesce(sum(reserved_usd),0)::float reserved, coalesce(sum(spent_usd),0)::float spent from public.daily_spend");
  return r as { reserved: number; spent: number };
};
