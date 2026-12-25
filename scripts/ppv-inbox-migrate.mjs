/**
 * Maintenance of the Commerce inbox. Reports only, unless told to write.
 *
 *   npm run ppv:inbox:migrate                       encrypt older records, or after a key change
 *   npm run ppv:inbox:migrate -- --apply --host X   write; X must be the storage host
 *     --accept-unverified ID,.. encrypt these records though the chain does not confirm them
 *     --erase-unverified ID,..  erase these records
 *
 *   ... -- --cleanup --login-app Y
 *                               second look at accounts deleted in the last month
 *   ... -- --absent --login-app Y
 *                               texts of parties without an account
 *   ... -- --ended --days N [--keep ID,..]
 *                               texts of agreements that ended more than N days ago
 *
 * Y must be the login provider's app id. Writing with these three also needs
 * --expect: the number that the same command reports as affected or due.
 *
 * Uses the app's own storage, RPC and login settings. Prints counts, and for
 * records that need a decision a hashed ID; never documents, addresses or
 * storage URLs. Exit 1 if a record needs a look, 2 if it refused to run.
 */
import { registerNextServerHooks } from "./lib/next-server-hooks.mjs";

registerNextServerHooks();
const { getWorkspaceStorageCredentials } = await import("../app/lib/auth-config.ts");
const {
  cleanUpDeletedAccounts,
  endAbsentPartiesAccess,
  eraseEndedCommerceInboxRecord,
  migrateCommerceInboxRecord,
} = await import("../app/lib/ppv/commerce-inbox.server.ts");
const { findWalletOwner } = await import("../app/lib/privy-server.ts");

const PREFIX = "gwap:sprint5:v1:ppv-commerce-inbox-envelope:";

async function* storedKeys(storage) {
  if (storage.kind === "postgres") {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: storage.url, max: 1 });
    try {
      let after = "";
      for (;;) {
        const { rows } = await pool.query(
          `SELECT storage_key FROM gwap_workspace_kv_v1
           WHERE starts_with(storage_key, $1) AND storage_key > $2
           ORDER BY storage_key LIMIT 200`,
          [PREFIX, after],
        );
        for (const row of rows) yield row.storage_key;
        if (rows.length < 200) return;
        after = rows.at(-1).storage_key;
      }
    } finally {
      await pool.end();
    }
  }
  const match = { MATCH: `${PREFIX}*`, COUNT: 200 };
  if (storage.kind === "direct") {
    const { createClient } = await import("redis");
    const client = createClient({ url: storage.url });
    client.on("error", () => {});
    await client.connect();
    try {
      for await (const keys of client.scanIterator(match)) yield* [keys].flat();
    } finally {
      await client.close();
    }
    return;
  }
  const { Redis } = await import("@upstash/redis");
  const client = new Redis({ url: storage.url, token: storage.token });
  let cursor = "0";
  do {
    const [next, keys] = await client.scan(cursor, { match: match.MATCH, count: 200 });
    yield* keys;
    cursor = String(next);
  } while (cursor !== "0");
}

const TAKES_VALUE = {
  "--apply": false,
  "--absent": false,
  "--cleanup": false,
  "--ended": false,
  "--host": true,
  "--login-app": true,
  "--expect": true,
  "--days": true,
  "--keep": true,
  "--accept-unverified": true,
  "--erase-unverified": true,
};
const given = new Map();
const flag = (name) => given.has(name);
const option = (name) => given.get(name);
const shortId = (key) => key.slice(PREFIX.length, PREFIX.length + 16);
const refuse = (message) => {
  console.error(message);
  process.exit(2);
};
// A word that is not understood may be half of a list of exceptions. Stop then.
for (let rest = process.argv.slice(2); rest.length > 0; ) {
  const name = rest.shift();
  if (!Object.hasOwn(TAKES_VALUE, name)) refuse(`Refusing to run: "${name}" is not understood. Lists are written without spaces.`);
  if (given.has(name)) refuse(`Refusing to run: ${name} is given twice.`);
  if (TAKES_VALUE[name] && (!rest[0] || rest[0].startsWith("--"))) refuse(`Refusing to run: ${name} needs a value.`);
  given.set(name, TAKES_VALUE[name] ? rest.shift() : true);
}
const apply = flag("--apply");
const storage = getWorkspaceStorageCredentials();
if (!storage) {
  refuse("Storage is not configured.");
}
const host = new URL(storage.url).host;
if (apply && option("--host") !== host) {
  refuse("Refusing to write: pass --host with the exact storage host.");
}

const keys = flag("--cleanup") ? [] : [...new Set(await Array.fromAsync(storedKeys(storage)))];

/** A mistyped ID must stop the run: the record it was meant for would be treated like the rest. */
function ids(name) {
  if (!flag(name)) return new Set();
  const wanted = option(name).split(",");
  const known = new Set(keys.map(shortId));
  if (wanted.some((id) => !known.has(id))) {
    refuse(`Refusing to run: ${name} needs IDs of stored records, exactly as printed.`);
  }
  return new Set(wanted);
}

function requireLoginApp() {
  const app = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  if (!app || option("--login-app") !== app) {
    refuse("Refusing to run: pass --login-app with the login provider's app id for this storage.");
  }
}

async function endAccessOfAbsentParties() {
  requireLoginApp();
  const known = new Map();
  const totals = { kept: 0, affected: 0, released: 0, erased: 0, refused: 0, missing: 0, failed: 0 };
  const visit = async (key, hasAccount, write) => {
    try {
      const outcome = await endAbsentPartiesAccess(key, hasAccount, { apply: write });
      totals[outcome] += 1;
      return outcome;
    } catch {
      totals.failed += 1;
      return "failed";
    }
  };
  const affected = [];
  for (const key of keys) {
    const outcome = await visit(
      key,
      async (wallet) => {
        if (!known.has(wallet)) known.set(wallet, (await findWalletOwner(wallet)) !== null);
        return known.get(wallet);
      },
      false,
    );
    if (outcome === "affected") affected.push(key);
  }
  const report = { parties: known.size, withAccount: [...known.values()].filter(Boolean).length };
  if (apply && affected.length > 0) {
    // With the wrong login app people look gone who are not. Only a person can tell.
    if (option("--expect") !== String(affected.length)) {
      console.log(JSON.stringify({ applied: false, ...report, ...totals }));
      refuse("Refusing to write: check that this is the right login app and that the number affected is plausible, then confirm it with --expect.");
    }
    // Asked again for each: someone may have signed up in the meantime.
    for (const key of affected) {
      await visit(key, async (wallet) => (await findWalletOwner(wallet)) !== null, true);
    }
  }
  console.log(JSON.stringify({ applied: apply, ...report, ...totals }));
  return totals.refused || totals.failed ? 1 : 0;
}

async function eraseEnded() {
  const days = Number(option("--days"));
  if (!Number.isInteger(days) || days < 1) refuse("Refusing to run: pass --days with a whole number of days.");
  const keep = ids("--keep");
  const totals = { active: 0, waiting: 0, due: 0, kept: 0, erased: 0, unverified: 0, refused: 0, missing: 0, failed: 0 };
  const visit = async (key, write) => {
    const outcome = await eraseEndedCommerceInboxRecord(key, { apply: write, days }).catch(() => "failed");
    totals[outcome] += 1;
    return outcome;
  };
  const due = [];
  for (const key of keys) {
    if (keep.has(shortId(key))) totals.kept += 1;
    else if ((await visit(key, false)) === "due") due.push(key);
  }
  if (!apply) for (const key of due) console.log(`due ${shortId(key)}`);
  if (apply && due.length > 0) {
    if (option("--expect") !== String(due.length)) {
      console.log(JSON.stringify({ applied: false, ...totals }));
      refuse("Refusing to write: confirm the number that is due with --expect.");
    }
    for (const key of due) await visit(key, true);
  }
  console.log(JSON.stringify({ applied: apply, ...totals }));
  return totals.refused || totals.failed ? 1 : 0;
}

async function cleanUp() {
  requireLoginApp();
  const affected = new Set();
  let report = await cleanUpDeletedAccounts({ apply: false, onAffected: (index) => affected.add(index) });
  if (apply) {
    if (report.failed > 0) {
      console.log(JSON.stringify({ applied: false, ...report }));
      refuse("Refusing to write: the report is not complete. Run it again.");
    }
    if (report.affected > 0 && option("--expect") !== String(report.affected)) {
      console.log(JSON.stringify({ applied: false, ...report }));
      refuse("Refusing to write: check that this is the right login app, then confirm the number affected with --expect.");
    }
    report = await cleanUpDeletedAccounts({ apply, only: affected });
  }
  console.log(JSON.stringify({ applied: apply, ...report }));
  return report.failed ? 1 : 0;
}

async function migrate() {
  const accept = ids("--accept-unverified");
  const erase = ids("--erase-unverified");
  const totals = { current: 0, reindex: 0, encrypt: 0, rotate: 0, unverified: 0, refused: 0, missing: 0, failed: 0 };
  for (const key of keys) {
    const id = shortId(key);
    try {
      const outcome = await migrateCommerceInboxRecord(key, {
        apply,
        acceptUnverified: accept.has(id),
        eraseUnverified: erase.has(id),
      });
      totals[outcome] += 1;
      if (outcome === "unverified" || outcome === "refused") console.log(`${outcome} ${id}`);
    } catch (error) {
      if (error?.code === "COMMERCE_INBOX_ENCRYPTION_UNAVAILABLE") {
        refuse("Encryption keys are missing or not valid.");
      }
      totals.failed += 1;
    }
  }
  console.log(JSON.stringify({ applied: apply, ...totals }));
  return totals.refused || totals.unverified || totals.failed ? 1 : 0;
}

const modes = { "--absent": endAccessOfAbsentParties, "--ended": eraseEnded, "--cleanup": cleanUp };
const chosen = Object.keys(modes).filter(flag);
if (chosen.length > 1) refuse("Refusing to run: choose one of --absent, --ended and --cleanup.");
process.exit(await (modes[chosen[0]] ?? migrate)());
