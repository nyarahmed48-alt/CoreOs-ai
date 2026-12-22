// Runs a command with TEST_DATABASE_URL set. Uses the one you provide, or starts
// a throwaway Postgres from the locally installed binaries.
import { execFileSync, spawnSync } from "node:child_process";
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [cmd, ...args] = process.argv.slice(2);
const run = (env) => spawnSync("npx", [cmd, ...args], { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1;
if (process.env.TEST_DATABASE_URL) process.exit(run({}));

const root = "/usr/lib/postgresql";
const version = existsSync(root) && readdirSync(root).sort((a, b) => b - a)[0];
if (!version) {
  console.error("No local Postgres found. Install one, or set TEST_DATABASE_URL to an EMPTY throwaway database.");
  process.exit(1);
}
const bin = (n) => join(root, version, "bin", n);
const dir = mkdtempSync(join(tmpdir(), "coreos-pg-"));
const asRoot = process.getuid() === 0; // Postgres refuses to run as root
const ids = asRoot ? { uid: +execFileSync("id", ["-u", "postgres"]), gid: +execFileSync("id", ["-g", "postgres"]) } : {};
if (asRoot) chownSync(dir, ids.uid, ids.gid);
const pg = (n, a) => execFileSync(bin(n), a, { ...ids, cwd: dir, stdio: ["ignore", "ignore", "inherit"] });
const port = String(20000 + (process.pid % 20000));
let code = 1;
try {
  pg("initdb", ["-D", `${dir}/data`, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C.UTF-8", "--no-sync"]);
  pg("pg_ctl", ["-D", `${dir}/data`, "-w", "-l", `${dir}/log`, "-o", `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off`, "start"]);
  code = run({ TEST_DATABASE_URL: `postgres://postgres@127.0.0.1:${port}/postgres` });
} finally {
  try { pg("pg_ctl", ["-D", `${dir}/data`, "-m", "immediate", "stop"]); } catch { /* never started */ }
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
