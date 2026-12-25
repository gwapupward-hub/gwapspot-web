/**
 * Encrypts older Commerce inbox records and re-encrypts after a key change.
 *
 *   npm run ppv:inbox:migrate                       report only
 *   npm run ppv:inbox:migrate -- --apply --host X   write; X must be the storage host
 *     --erase-overdue           erase records past the retention period
 *     --accept-unverified ID,.. encrypt these records though the chain does not confirm them
 *     --erase-unverified ID,..  erase these records
 *
 *   npm run ppv:inbox:migrate -- --absent --login-app Y
 *     Finds texts of parties without an account. With --apply --host X it ends their access.
 *     Y must be the login provider's app id. It refuses if that provider knows none of the
 *     parties, or if many are affected; --expect N confirms the number.
 *
 * Uses the app's own storage, RPC and login settings. Prints counts, and for
 * records that need a decision a hashed ID; never documents, addresses or
 * storage URLs. Exit 1 if a record needs a look, 2 if it refused to run.
 */
import { registerNextServerHooks } from "./lib/next-server-hooks.mjs";

registerNextServerHooks();
const { getWorkspaceStorageCredentials } = await import("../app/lib/auth-config.ts");
const { endAbsentPartiesAccess, migrateCommerceInboxRecord } = await import(
  "../app/lib/ppv/commerce-inbox.server.ts"
);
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

const flag = (name) => process.argv.includes(name);
const option = (name) => (flag(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const ids = (name) => new Set((option(name) ?? "").split(",").filter(Boolean));
const refuse = (message) => {
  console.error(message);
  process.exit(2);
};
const apply = flag("--apply");
const storage = getWorkspaceStorageCredentials();
if (!storage) {
  console.error("Storage is not configured.");
  process.exit(2);
}
const host = new URL(storage.url).host;
if (apply && option("--host") !== host) {
  refuse("Refusing to write: pass --host with the exact storage host.");
}

const keys = [...new Set(await Array.fromAsync(storedKeys(storage)))];

async function endAccessOfAbsentParties() {
  const app = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  if (!app || option("--login-app") !== app) {
    refuse("Refusing to run: pass --login-app with the login provider's app id for this storage.");
  }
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
    // The wrong login app knows nobody, and would make every text look abandoned.
    const many = affected.length > Math.max(10, keys.length / 5);
    if ((report.withAccount === 0 || many) && option("--expect") !== String(affected.length)) {
      console.log(JSON.stringify({ applied: false, ...report, ...totals }));
      refuse("Refusing to write: too many parties without an account. Is this the right login app? If so, confirm the number with --expect.");
    }
    // Asked again for each: someone may have signed up in the meantime.
    for (const key of affected) {
      await visit(key, async (wallet) => (await findWalletOwner(wallet)) !== null, true);
    }
  }
  console.log(JSON.stringify({ applied: apply, ...report, ...totals }));
  return totals.refused || totals.failed ? 1 : 0;
}

async function migrate() {
  const accept = ids("--accept-unverified");
  const erase = ids("--erase-unverified");
  const totals = { current: 0, reindex: 0, encrypt: 0, rotate: 0, unverified: 0, refused: 0, missing: 0, failed: 0, overdue: 0 };
  for (const key of keys) {
    const id = key.slice(PREFIX.length, PREFIX.length + 16);
    try {
      const { outcome, overdue } = await migrateCommerceInboxRecord(key, {
        apply,
        acceptUnverified: accept.has(id),
        eraseUnverified: erase.has(id),
        eraseOverdue: flag("--erase-overdue"),
      });
      totals[outcome] += 1;
      if (overdue) totals.overdue += 1;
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

process.exit(flag("--absent") ? await endAccessOfAbsentParties() : await migrate());
