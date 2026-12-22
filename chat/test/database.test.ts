import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { as, chatDb, newUser, pool, resetDb, spend, sql } from "./db";

beforeEach(resetDb);
afterAll(() => pool.end());

const begin = (user: string, o: Partial<Parameters<typeof chatDb.begin>[0]> = {}) =>
  chatDb.begin({ user, model: "verano", conversation: null, content: "hello", systemBytes: 100, ...o }) as Promise<any>;
const finish = (request: string, o = {}) =>
  chatDb.settle({ request, cost: 0.001, content: "reply", status: "complete", refund: false, ...o });

describe("data isolation", () => {
  it("lets a user see only their own rows, and anon nothing", async () => {
    const [a, b] = [await newUser(), await newUser()];
    await finish((await begin(a)).request_id);
    for (const t of ["profiles", "conversations", "messages", "usage_daily"]) {
      const col = t === "profiles" ? "id" : "user_id";
      expect((await as(a, `select * from public.${t} where ${col} = $1`, [a])).rowCount, t).toBeGreaterThan(0);
      expect((await as(b, `select * from public.${t} where ${col} = $1`, [a])).rowCount, t).toBe(0);
      await expect(as("anon", `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
    }
  });

  it("stops a user renaming or deleting someone else's chat", async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { conversation_id: id } = await begin(a);
    expect((await as(b, "update public.conversations set title='x' where id=$1", [id])).rowCount).toBe(0);
    expect((await as(b, "delete from public.conversations where id=$1", [id])).rowCount).toBe(0);
    expect((await as(a, "update public.conversations set title='mine' where id=$1", [id])).rowCount).toBe(1);
    expect((await as(a, "delete from public.conversations where id=$1", [id])).rowCount).toBe(1);
    expect(await sql("select * from public.messages")).toHaveLength(0);
  });

  it("refuses to continue someone else's chat", async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { conversation_id } = await begin(a);
    expect(await begin(b, { conversation: conversation_id })).toEqual({ error: "not_found" });
  });

  it("hides settings, spend and ledger, and blocks forged messages, consent and usage", async () => {
    const a = await newUser();
    const { conversation_id: c } = await begin(a);
    for (const q of [
      "select * from public.app_settings", "update public.app_settings set daily_cap_usd = 999",
      "select * from public.model_limits", "select * from public.daily_spend", "select * from public.chat_requests",
      `insert into public.messages (conversation_id,user_id,role,content) values ('${c}','${a}','assistant','forged')`,
      "update public.usage_daily set messages = 0", "delete from public.usage_daily",
      "update public.profiles set ai_consent_at = now()", `update public.conversations set user_id = '${a}'`,
      `select public.begin_chat('${a}','verano',null,'hi',0)`,
      `select public.settle_chat(gen_random_uuid(),0,'x','complete',true)`,
      "select public.correct_chat_cost(gen_random_uuid(),0)",
    ]) await expect(as(a, q), q).rejects.toThrow(/permission denied/);
  });

  it("has row level security on every public table", async () => {
    expect(await sql("select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity")).toEqual([]);
  });
});

describe("limits", () => {
  it("enforces the daily limit per user and per model", async () => {
    await sql("update public.model_limits set daily_messages = 2 where model = 'verano'");
    const [a, b] = [await newUser(), await newUser()];
    await begin(a); await begin(a);
    expect(await begin(a)).toEqual({ error: "user_limit", limit: 2 });
    expect(await begin(a, { model: "calyx" })).toHaveProperty("request_id");
    expect(await begin(b)).toHaveProperty("request_id");
  });

  it("holds the user limit against simultaneous requests", async () => {
    await sql("update public.model_limits set daily_messages = 3");
    const a = await newUser();
    const all = await Promise.all(Array.from({ length: 12 }, () => begin(a)));
    expect(all.filter((r) => r.request_id)).toHaveLength(3);
  });

  it("never reserves past the spending cap, even all at once", async () => {
    await sql("update public.app_settings set daily_cap_usd = 0.02");
    const users = await Promise.all(Array.from({ length: 15 }, () => newUser()));
    const all = await Promise.all(users.map((u) => begin(u)));
    const { reserved } = await spend();
    expect(all.some((r) => r.request_id)).toBe(true);
    expect(all.some((r) => r.error === "global_cap")).toBe(true);
    expect(reserved).toBeLessThanOrEqual(0.02);
  });

  it("obeys the kill switch and the per-model switch", async () => {
    const a = await newUser();
    await sql("update public.model_limits set enabled = false where model = 'calyx'");
    expect(await begin(a, { model: "calyx" })).toEqual({ error: "model_disabled" });
    await sql("update public.app_settings set ai_enabled = false");
    expect(await begin(a)).toEqual({ error: "ai_disabled" });
    expect(await sql("select * from public.messages")).toHaveLength(0);
  });

  it("requires consent, and rejects blank and overlong messages", async () => {
    expect(await begin(await newUser(false))).toEqual({ error: "consent_required" });
    const a = await newUser();
    expect(await begin(a, { content: " \n " })).toEqual({ error: "invalid_request" });
    expect(await begin(a, { content: "ا".repeat(4001) })).toEqual({ error: "message_too_long", limit: 4000 });
    expect(await begin(a, { content: "ا".repeat(4000) })).toHaveProperty("request_id");
  });

  it("sends only as much history as the context cap allows, oldest first", async () => {
    await sql("update public.app_settings set max_context_chars = 25");
    const a = await newUser();
    const first = await begin(a, { content: "1111111111" });
    await finish(first.request_id, { content: "2222222222" });
    const r = await begin(a, { conversation: first.conversation_id, content: "3333333333" });
    expect(r.messages).toEqual([{ role: "assistant", content: "2222222222" }, { role: "user", content: "3333333333" }]);
  });
});

describe("money", () => {
  it("swaps the reservation for the real cost, once", async () => {
    const { request_id } = await begin(await newUser());
    await finish(request_id, { cost: 0.0004 });
    expect(await finish(request_id, { cost: 9 })).toBeNull();
    expect(await spend()).toEqual({ reserved: 0, spent: 0.0004 });
  });

  it("counts the full reservation when the cost is unknown, then corrects it", async () => {
    const { request_id } = await begin(await newUser());
    const { reserved } = await spend();
    await finish(request_id, { cost: null });
    expect((await spend()).spent).toBeCloseTo(reserved, 6);
    await chatDb.correctCost(request_id, 0.0002);
    expect(await spend()).toEqual({ reserved: 0, spent: 0.0002 });
  });

  it("removes a deleted account's data but keeps the spend", async () => {
    const a = await newUser();
    await finish((await begin(a)).request_id, { cost: 0.01 });
    await sql("delete from auth.users where id = $1", [a]);
    for (const t of ["profiles", "conversations", "messages", "usage_daily"]) expect(await sql(`select * from public.${t}`), t).toHaveLength(0);
    expect((await spend()).spent).toBe(0.01);
    expect(await sql("select user_id from public.chat_requests")).toEqual([{ user_id: null }]);
  });

  it("opens the owner settings to listed, confirmed emails only", async () => {
    const get = "select public.get_owner_settings() r", put = "select public.save_owner_settings($1)";
    const [owner, other] = [await newUser(), await newUser()];
    await sql("update auth.users set email = 'Boss@Example.com', email_confirmed_at = now() where id = $1", [owner]);
    await sql("update auth.users set email_confirmed_at = now() where id = $1", [other]);
    await expect(as(owner, get)).rejects.toThrow(/not allowed/);
    await sql("insert into public.admins values ('boss@example.com')");
    const settings = (await as(owner, get)).rows[0].r;
    settings.daily_cap_usd = 7; settings.models.calyx.engine = " maker/model-1.5:free "; settings.models.verano.daily_messages = 3;
    for (const who of [other, "anon"]) {
      await expect(as(who, get)).rejects.toThrow(/not allowed|permission denied/);
      await expect(as(who, put, [settings])).rejects.toThrow(/not allowed|permission denied/);
      await expect(as(who, "insert into public.admins values ('me@example.com')")).rejects.toThrow(/permission denied/);
    }
    await as(owner, put, [settings]);
    const saved = (await as(owner, get)).rows[0].r;
    expect([saved.daily_cap_usd, saved.models.calyx.engine, saved.models.verano.daily_messages, saved.models.aurelis.engine]).toEqual([7, "maker/model-1.5:free", 3, ""]);

    // one bad value: nothing is saved
    await expect(as(owner, put, [{ ...saved, daily_cap_usd: 99, models: { ...saved.models, calyx: { ...saved.models.calyx, engine: "no slash" } } }])).rejects.toThrow(/check constraint/);
    await expect(as(owner, put, [{ ...saved, ai_enabled: null }])).rejects.toThrow(/null value/);
    expect((await as(owner, get)).rows[0].r).toEqual(saved);
    await sql("update auth.users set email_confirmed_at = null where id = $1", [owner]);
    await expect(as(owner, get)).rejects.toThrow(/not allowed/);
  });

  it("lets a user delete only their own account", async () => {
    const [a, b] = [await newUser(), await newUser()];
    await begin(a); await begin(b);
    await expect(as("anon", "select public.delete_my_account()")).rejects.toThrow(/permission denied/);
    await as(a, "select public.delete_my_account()");
    expect((await sql("select id from auth.users")).map((r) => r.id)).toEqual([b]);
    expect((await sql("select user_id from public.messages")).map((r) => r.user_id)).toEqual([b]);
  });

  it("survives the chat being deleted mid-reply", async () => {
    const a = await newUser();
    const { request_id, conversation_id } = await begin(a);
    await as(a, "delete from public.conversations where id=$1", [conversation_id]);
    expect(await finish(request_id)).toBeNull();
    expect((await spend()).reserved).toBe(0);
  });
});
