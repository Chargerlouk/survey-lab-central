// Keeps the central site's database (and the public demo's) from being paused.
//
// A free Supabase project is paused after a week without use, and its address
// disappears until someone restores it by hand: that is what stopped the
// central site in December 2026. This asks each database one harmless question
// a day, with the PUBLIC keys already in config.js — nothing secret, nothing
// written, no records read.
//
// Published with the central site (npm run publish:central) as
// .github/keep-awake.mjs and run every day by .github/workflows/keep-awake.yml
// in the public repository. When a database does not answer, the run fails,
// and GitHub emails the account that published it.
//
//   node keep-awake.mjs [path/to/config.js]
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/** The databases in a central config.js: the central site's own, then the demo's. */
export function targets(cfg) {
  const out = [];
  if (cfg?.supabaseUrl && cfg?.publishableKey) out.push({ name: "central", url: cfg.supabaseUrl, key: cfg.publishableKey, rpc: "is_operator" });
  if (cfg?.demo?.supabaseUrl && cfg?.demo?.publicKey) out.push({ name: "demo", url: cfg.demo.supabaseUrl, key: cfg.demo.publicKey, rpc: "demo_status" });
  return out;
}

/**
 * One question to the database itself (through its REST door, which is what
 * Supabase counts as use) and one to its sign-in service. Any answer below 500
 * means it is awake — "permission denied" included: the database still had to
 * answer it.
 */
export async function wake(t, fetchImpl = fetch) {
  const ask = async (p, init) => {
    try {
      const r = await fetchImpl(`${t.url}${p}`, { ...init, signal: AbortSignal.timeout(20000) });
      return r.status;
    } catch {
      return 0;
    }
  };
  const headers = { apikey: t.key, "Content-Type": "application/json" };
  const rest = await ask(`/rest/v1/rpc/${t.rpc}`, { method: "POST", headers, body: "{}" });
  const auth = await ask("/auth/v1/health", { headers: { apikey: t.key } });
  const up = (s) => s > 0 && s < 500;
  return { name: t.name, url: t.url, rest, auth, awake: up(rest) && up(auth) };
}

export function readConfig(file) {
  const box = { window: {} };
  vm.runInNewContext(readFileSync(file, "utf8"), box);
  return box.window.__CENTRAL_CONFIG__ ?? {};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = process.argv[2] ?? path.resolve(here, "..", "config.js");
  const list = targets(readConfig(file));
  if (!list.length) {
    console.error(`No databases in ${file}.`);
    process.exit(1);
  }
  let down = 0;
  for (const t of list) {
    const r = await wake(t);
    const said = (s) => (s ? String(s) : "no answer");
    console.log(`${r.awake ? "awake" : "NOT ANSWERING"}  ${r.name}  ${r.url}  (database ${said(r.rest)}, sign-in ${said(r.auth)})`);
    if (!r.awake) down++;
  }
  if (down) {
    console.error(
      "\nA database did not answer. If its address no longer exists, its Supabase project is paused or deleted:" +
        "\nopen https://supabase.com/dashboard/projects and restore it.",
    );
    process.exit(1);
  }
}
