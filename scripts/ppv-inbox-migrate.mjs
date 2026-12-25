/**
 * Encrypts older Commerce inbox records and re-encrypts after a key change.
 *
 *   npm run ppv:inbox:migrate                       report only
 *   npm run ppv:inbox:migrate -- --apply --host X   write; X must be the storage host
 *     --accept-unverified   also encrypt records the chain does not confirm
 *     --erase-overdue       erase records past the retention period
 *   npm run ppv:inbox:migrate -- --orphans          find texts whose parties have no account;
 *                                                   with --apply --host X, erase them
 *
 * Uses the app's own storage, RPC and login settings. Prints counts, never
 * documents, addresses or storage URLs. Exit 1 if a record needs a look.
 */
import { registerNextServerHooks } from "./lib/next-server-hooks.mjs";

registerNextServerHooks();
const { getWorkspaceStorageCredentials } = await import("../app/lib/auth-config.ts");
const { eraseOrphanedCommerceInboxRecord, migrateCommerceInboxRecord } = await import(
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
const apply = flag("--apply");
const storage = getWorkspaceStorageCredentials();
if (!storage) {
  console.error("Storage is not configured.");
  process.exit(2);
}
const host = new URL(storage.url).host;
if (apply && process.argv[process.argv.indexOf("--host") + 1] !== host) {
  console.error("Refusing to write: pass --host with the exact storage host.");
  process.exit(2);
}

const owners = new Map();
const hasAccount = async (wallet) => {
  if (!owners.has(wallet)) owners.set(wallet, (await findWalletOwner(wallet)) !== null);
  return owners.get(wallet);
};
const orphans = flag("--orphans");
const totals = orphans
  ? { kept: 0, orphaned: 0, refused: 0, missing: 0, failed: 0 }
  : { current: 0, reindex: 0, encrypt: 0, rotate: 0, unverified: 0, refused: 0, missing: 0, failed: 0, overdue: 0 };
for (const key of new Set(await Array.fromAsync(storedKeys(storage)))) {
  try {
    if (orphans) {
      totals[await eraseOrphanedCommerceInboxRecord(key, hasAccount, { apply })] += 1;
      continue;
    }
    const { outcome, overdue } = await migrateCommerceInboxRecord(key, {
      apply,
      acceptUnverified: flag("--accept-unverified"),
      eraseOverdue: flag("--erase-overdue"),
    });
    totals[outcome] += 1;
    if (overdue) totals.overdue += 1;
  } catch (error) {
    if (error?.code === "COMMERCE_INBOX_ENCRYPTION_UNAVAILABLE") {
      console.error("Encryption keys are missing or not valid.");
      process.exit(2);
    }
    totals.failed += 1;
  }
}
console.log(JSON.stringify({ applied: apply, ...totals }));
process.exit(totals.refused || totals.unverified || totals.failed ? 1 : 0);
