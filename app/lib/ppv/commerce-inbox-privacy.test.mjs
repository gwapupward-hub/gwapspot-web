import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import test, { beforeEach } from "node:test";
import { Keypair } from "@solana/web3.js";
import { registerNextServerHooks } from "../../../scripts/lib/next-server-hooks.mjs";
import { world } from "./test-support/inbox-world.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const double = (name) => new URL(`./test-support/${name}`, import.meta.url).href;
registerNextServerHooks(
  new Map([
    [here("../redis"), double("redis-double.mjs")],
    [here("../privy-server"), double("privy-double.mjs")],
    [here("./commerce.server"), double("chain-double.mjs")],
  ]),
);

const inbox = await import("./commerce-inbox.server.ts");
const crypto = await import("./commerce-inbox-crypto.ts");
const { hashDocumentHexV1 } = await import("../ppv-sdk/canonical.ts");
const { getPrivateStorageKey } = await import("./test-support/redis-double.mjs");
const route = await import("../../api/ppv/commerce/inbox/route.ts");
const account = await import("../../api/account/route.ts");
const cleanup = await import("../../api/ppv/commerce/inbox/cleanup/route.ts");

const CANARY = "CANARY-acquisition-price-4417";
const key = (id) => `${id}:${randomBytes(32).toString("base64")}`;
const K1 = key("k1");
const K2 = key("k2");
const CRON = "synthetic-cron-secret-that-is-long-enough";
const address = () => Keypair.generate().publicKey.toBase58();

let alice;
let bob;
let mallory;
let logs;

function person(name) {
  const identity = {
    userId: `did:privy:${name}`,
    displayName: name,
    email: "Wallet account",
    embeddedWallet: null,
    verifiedWallet: address(),
    walletProvider: "external",
    walletProviderLabel: "Test",
  };
  world.identities.set(name, identity);
  return { name, wallet: identity.verifiedWallet, identity };
}

const realNow = Date.now;
const MINUTE = 60_000;
const DAY = 86_400_000;
/** Moves the clock for the inbox and for the storage double. */
const wait = (ms) => {
  const now = Date.now;
  Date.now = () => now() + ms;
};

beforeEach(() => {
  Date.now = realNow;
  world.store.clear();
  world.identities.clear();
  world.chain.clear();
  world.deletedUsers.length = 0;
  world.fault = null;
  world.chainDown = false;
  world.chainPause = null;
  world.privyDown = false;
  world.ownerPause = null;
  world.deleteUserFails = false;
  world.deleteUserLate = null;
  world.beforeDeleteUser = null;
  world.afterDeleteUser = null;
  process.env.PPV_CLUSTER = "devnet";
  process.env.PPV_COMMERCE_INBOX_ENABLED = "true";
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = "synthetic-app";
  process.env.PRIVY_APP_SECRET = "synthetic-secret";
  process.env.UPSTASH_REDIS_REST_URL = "https://storage.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "synthetic";
  process.env.PPV_INBOX_ENCRYPTION_KEYS = K1;
  delete process.env.PPV_COMMERCE_INBOX_READ_LEGACY;
  delete process.env.PPV_COMMERCE_INBOX_CLEANUP;
  process.env.CRON_SECRET = CRON;
  alice = person("alice");
  bob = person("bob");
  mallory = person("mallory");
  logs = [];
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    console[level] = (...values) =>
      logs.push(
        values
          .map((value) =>
            value instanceof Error ? value.stack : JSON.stringify(value),
          )
          .join(" "),
      );
  }
});

const signature = (signer, agreement) => ({
  signer,
  versionSigned: agreement.version,
  contentHashSigned: agreement.contentHash,
  termsHashSigned: agreement.termsHash,
  signedAt: 1_766_500_000,
});

async function agreement(a, b, { signedByB = false, label = CANARY } = {}) {
  const content = JSON.stringify({ title: `Title ${label}`, body: label });
  const terms = JSON.stringify({ price: label });
  const record = {
    agreementAddress: address(),
    agreementId: randomBytes(32).toString("hex"),
    partyA: a.wallet,
    partyB: b.wallet,
    version: 1,
    state: signedByB ? "executed" : "pending",
    sigA: null,
    sigB: null,
    contentHash: await hashDocumentHexV1(JSON.parse(content)),
    termsHash: await hashDocumentHexV1(JSON.parse(terms)),
    createdAt: 1_766_400_000,
    expiresAt: 1_769_000_000,
    executedAt: signedByB ? 1_766_500_000 : 0,
    cancelledAt: 0,
  };
  record.sigA = signature(a.wallet, record);
  if (signedByB) record.sigB = signature(b.wallet, record);
  world.chain.set(record.agreementId, record);
  return { ...record, content, terms };
}

function call(handler, who, { method = "GET", body, query = "", headers = {} } = {}) {
  return handler(
    new Request(`https://app.gwapspot.com/api/ppv/commerce/inbox${query}`, {
      method,
      headers: {
        "x-forwarded-host": "app.gwapspot.com",
        ...(who ? { authorization: `Bearer ${who.name}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const sync = (who, item, extra = {}) =>
  call(route.POST, who, {
    method: "POST",
    body: {
      partyA: item.partyA,
      agreementIdHex: item.agreementId,
      content: item.content,
      terms: item.terms,
      ...extra,
    },
  });
const migrate = (item, options) =>
  inbox.migrateCommerceInboxRecord(envelope(item), options);
const list = async (who) => (await call(route.GET, who)).json();
const drop = (who, item) =>
  call(route.DELETE, who, {
    method: "DELETE",
    query: `?agreement=${item.agreementAddress}`,
  });
const deleteAccount = (who) =>
  call(account.DELETE, who, { method: "DELETE", body: { confirmation: "DELETE" } });

const envelope = (item) =>
  getPrivateStorageKey("ppv-commerce-inbox-envelope", item.agreementAddress);
const index = (who) => getPrivateStorageKey("ppv-commerce-inbox-index", who.wallet);
const stored = (item) => JSON.parse(world.store.get(envelope(item)).json);
const overwrite = (item, change) =>
  world.store.set(envelope(item), {
    json: JSON.stringify(change(stored(item))),
    expiresAt: null,
  });
const wholeStore = () => [...world.store.values()].map((entry) => entry.json).join("\n");
/** Texts and lists; the marks of deleted accounts are meant to stay. */
const leftOver = () =>
  [...world.store.keys()].filter((name) => /ppv-commerce-inbox-(envelope|index)/.test(name));
const mentions = (text, item) => text.includes(item.agreementAddress);

/** What the version before encryption wrote. */
async function storeLegacy(item, a, b) {
  const { agreementId, ...metadata } = item;
  world.store.set(envelope(item), {
    json: JSON.stringify({
      schemaVersion: 1,
      ...metadata,
      agreementIdHex: agreementId,
      title: `Title ${CANARY}`,
      inboxUpdatedAt: "2026-12-01T00:00:00.000Z",
    }),
    expiresAt: null,
  });
  for (const who of [a, b]) {
    const before = world.store.get(index(who));
    const addresses = before ? JSON.parse(before.json).addresses : [];
    world.store.set(index(who), {
      json: JSON.stringify({
        schemaVersion: 1,
        addresses: [item.agreementAddress, ...addresses],
      }),
      expiresAt: null,
    });
  }
}

test("both parties read the exact text; storage holds none of it", async () => {
  const item = await agreement(alice, bob);
  assert.equal((await sync(alice, item)).status, 200);
  assert.equal(wholeStore().includes(CANARY), false);
  assert.equal(stored(item).schemaVersion, 2);
  for (const who of [alice, bob]) {
    const seen = await list(who);
    assert.equal(seen.unreadable, 0);
    assert.equal(seen.items.length, 1);
    assert.equal(seen.items[0].content, item.content);
    assert.equal(seen.items[0].terms, item.terms);
    assert.equal(seen.items[0].title, `Title ${CANARY}`);
    assert.equal("sealed" in seen.items[0], false);
    assert.equal("releasedBy" in seen.items[0], false);
  }
  assert.equal((await list(bob)).pendingIncoming, 1);
});

test("the same text is stored differently every time", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const first = stored(item).sealed;
  await sync(alice, item);
  assert.notEqual(stored(item).sealed.nonce, first.nonce);
  assert.notEqual(stored(item).sealed.data, first.data);
});

test("text outside plain ASCII survives", async () => {
  const item = await agreement(alice, bob, { label: "Vertrag für 東京 💼 \u0000 \u2028" });
  assert.equal((await sync(alice, item)).status, 200);
  assert.equal((await list(bob)).items[0].content, item.content);
});

test("no session, wrong host and foreign origin are refused on every method", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  for (const [method, handler] of [["GET", route.GET], ["POST", route.POST], ["DELETE", route.DELETE]]) {
    const body = method === "POST" ? {} : undefined;
    assert.equal((await call(handler, null, { method, body })).status, 401);
    assert.equal((await call(handler, { name: "nobody" }, { method, body })).status, 401);
    assert.equal(
      (await call(handler, alice, { method, body, headers: { "x-forwarded-host": "www.gwapspot.com" } })).status,
      403,
    );
    if (method !== "GET") {
      assert.equal(
        (await call(handler, alice, { method, body, headers: { origin: "https://evil.example" } })).status,
        403,
      );
    }
  }
  assert.equal((await list(bob)).items.length, 1);
});

test("a stranger cannot list, sync or delete, and learns nothing from trying", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const before = world.store.get(envelope(item)).json;
  assert.deepEqual(await list(mallory), { items: [], pendingIncoming: 0, unreadable: 0, notShown: 0 });

  const refused = await sync(mallory, item, { authority: alice.wallet, partyB: mallory.wallet });
  assert.equal(refused.status, 403);

  const existing = await drop(mallory, item);
  const invented = await drop(mallory, { agreementAddress: address() });
  assert.equal(existing.status, 404);
  assert.equal(invented.status, 404);
  assert.deepEqual(await existing.json(), await invented.json());
  assert.equal(world.store.get(envelope(item)).json, before);
});

test("an address planted in a stranger's index shows nothing", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.store.set(index(mallory), {
    json: JSON.stringify({ schemaVersion: 1, addresses: [item.agreementAddress] }),
    expiresAt: null,
  });
  assert.deepEqual((await list(mallory)).items, []);
});

test("changing the stored party does not hand the text to another wallet", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  overwrite(item, (record) => ({ ...record, partyB: mallory.wallet }));
  world.store.set(index(mallory), world.store.get(index(bob)));
  const seen = await list(mallory);
  assert.deepEqual(seen.items, []);
  assert.equal(seen.unreadable, 1);
});

test("moving encrypted text between two agreements is detected", async () => {
  const one = await agreement(alice, bob, { label: "one" });
  const two = await agreement(alice, bob, { label: "two" });
  await sync(alice, one);
  await sync(alice, two);
  const { sealed } = stored(one);
  overwrite(two, (record) => ({ ...record, sealed }));
  const seen = await list(alice);
  assert.equal(seen.items.length, 1);
  assert.equal(seen.items[0].agreementAddress, one.agreementAddress);
  assert.equal(seen.unreadable, 1);
});

test("every stored field that is shown is protected", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  const good = world.store.get(envelope(item));
  const flip = (value) => {
    const bytes = Buffer.from(value, "base64");
    bytes[0] ^= 1;
    return bytes.toString("base64");
  };
  const changes = {
    data: (r) => ({ ...r, sealed: { ...r.sealed, data: flip(r.sealed.data) } }),
    nonce: (r) => ({ ...r, sealed: { ...r.sealed, nonce: flip(r.sealed.nonce) } }),
    tag: (r) => ({ ...r, sealed: { ...r.sealed, tag: flip(r.sealed.tag) } }),
    shortTag: (r) => ({
      ...r,
      sealed: { ...r.sealed, tag: Buffer.from(r.sealed.tag, "base64").subarray(0, 4).toString("base64") },
    }),
    algorithm: (r) => ({ ...r, sealed: { ...r.sealed, algorithm: "none" } }),
    noSeal: (r) => ({ ...r, sealed: null }),
    state: (r) => ({ ...r, state: "cancelled" }),
    version: (r) => ({ ...r, version: 2 }),
    sigB: (r) => ({ ...r, sigB: null }),
    signer: (r) => ({ ...r, sigA: { ...r.sigA, signer: mallory.wallet } }),
    contentHash: (r) => ({ ...r, contentHash: "0".repeat(64) }),
    termsHash: (r) => ({ ...r, termsHash: "0".repeat(64) }),
    agreementIdHex: (r) => ({ ...r, agreementIdHex: "0".repeat(64) }),
    createdAt: (r) => ({ ...r, createdAt: 1 }),
    expiresAt: (r) => ({ ...r, expiresAt: 1 }),
    executedAt: (r) => ({ ...r, executedAt: 1 }),
    cancelledAt: (r) => ({ ...r, cancelledAt: 1 }),
    inboxUpdatedAt: (r) => ({ ...r, inboxUpdatedAt: "2030-01-01T00:00:00.000Z" }),
  };
  for (const [name, change] of Object.entries(changes)) {
    world.store.set(envelope(item), good);
    overwrite(item, change);
    const seen = await list(alice);
    assert.deepEqual([seen.items.length, seen.unreadable], [0, 1], name);
  }
  world.store.set(envelope(item), good);
  assert.equal((await list(alice)).items.length, 1);
});

test("a readable record planted in storage is refused unless migration is on", async () => {
  const item = await agreement(alice, bob);
  await storeLegacy(item, alice, bob);
  assert.deepEqual([(await list(alice)).items.length, (await list(alice)).unreadable], [0, 1]);
  process.env.PPV_COMMERCE_INBOX_READ_LEGACY = "true";
  assert.equal((await list(alice)).items[0].content, item.content);
});

test("without a usable key nothing is written and nothing is shown", async () => {
  const item = await agreement(alice, bob);
  const zero = Buffer.alloc(32).toString("base64");
  const short = randomBytes(16).toString("base64");
  for (const value of [undefined, "", "k1", "k1:", `k1:${short}`, `k1:${zero}`, `K 1:${zero}`, `${K1},${key("k1")}`, `${K1},`, `${K1},k2:${K1.slice(3)}`, `k1:${Buffer.from("a passphrase with 32 characters!").toString("base64")}`]) {
    if (value === undefined) delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
    else process.env.PPV_INBOX_ENCRYPTION_KEYS = value;
    const response = await sync(alice, item);
    assert.equal(response.status, 503, String(value));
    assert.equal((await response.json()).code, "COMMERCE_INBOX_ENCRYPTION_UNAVAILABLE");
    assert.equal((await call(route.GET, alice)).status, 503);
    assert.equal(world.store.has(envelope(item)), false);
    assert.equal(wholeStore().includes(CANARY), false);
  }
});

test("another key with the same or a different name does not open a record", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  for (const keys of [K2, key("k1")]) {
    process.env.PPV_INBOX_ENCRYPTION_KEYS = keys;
    const seen = await list(alice);
    assert.deepEqual([seen.items.length, seen.unreadable], [0, 1]);
  }
  process.env.PPV_INBOX_ENCRYPTION_KEYS = K1;
  assert.equal((await list(alice)).items.length, 1);
});

test("key rotation: both keys read, records move, then the old key is not needed", async () => {
  const old = await agreement(alice, bob);
  await sync(alice, old);
  process.env.PPV_INBOX_ENCRYPTION_KEYS = `${K2},${K1}`;
  const fresh = await agreement(alice, bob);
  await sync(alice, fresh);
  assert.equal(stored(fresh).sealed.keyId, "k2");
  assert.equal((await list(alice)).items.length, 2);

  assert.equal(await migrate(old, { apply: false }), "rotate");
  assert.equal(stored(old).sealed.keyId, "k1");
  assert.equal(await migrate(old, { apply: true }), "rotate");
  assert.equal(await migrate(old, { apply: true }), "current");

  process.env.PPV_INBOX_ENCRYPTION_KEYS = K2;
  const seen = await list(bob);
  assert.deepEqual([seen.items.length, seen.unreadable], [2, 0]);
});

test("dropping a key too early hides records, and migration does not touch them", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  process.env.PPV_INBOX_ENCRYPTION_KEYS = K2;
  const before = world.store.get(envelope(item)).json;
  assert.equal(await migrate(item, { apply: true }), "refused");
  assert.equal(world.store.get(envelope(item)).json, before);
});

test("migration encrypts, keeps the text, repeats safely, and refuses changed text", async () => {
  const good = await agreement(alice, bob);
  const changed = await agreement(alice, bob);
  await storeLegacy(good, alice, bob);
  await storeLegacy({ ...changed, content: JSON.stringify({ body: "changed" }) }, alice, bob);
  assert.equal(await migrate(good, { apply: false }), "encrypt");
  assert.equal(stored(good).schemaVersion, 1);
  assert.equal(await migrate(good, { apply: true }), "encrypt");
  assert.equal(await migrate(good, { apply: true }), "current");
  assert.equal(JSON.stringify(stored(good)).includes(CANARY), false);
  assert.equal(await migrate(changed, { apply: true }), "refused");
  assert.equal(stored(changed).schemaVersion, 1);
  const seen = await list(bob);
  assert.equal(seen.items[0].content, good.content);
  assert.equal(seen.items[0].inboxUpdatedAt, "2026-12-01T00:00:00.000Z");
});

test("a record under a key that is not its own is refused", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const wrong = getPrivateStorageKey("ppv-commerce-inbox-envelope", address());
  world.store.set(wrong, world.store.get(envelope(item)));
  assert.equal(await inbox.migrateCommerceInboxRecord(wrong, { apply: true }), "refused");
});

test("migration makes a record findable again that the old index had dropped", async () => {
  const item = await agreement(alice, bob);
  await storeLegacy(item, alice, bob);
  world.store.delete(index(alice));
  await inbox.migrateCommerceInboxRecord(envelope(item), { apply: true });
  assert.equal((await list(alice)).items.length, 1);
});

test("migration interrupted at every storage step loses nothing and can be finished", async () => {
  const item = await agreement(alice, bob);
  let steps = 0;
  world.fault = () => { steps += 1; };
  await storeLegacy(item, alice, bob);
  await inbox.migrateCommerceInboxRecord(envelope(item), { apply: true });
  const total = steps;
  assert.ok(total > 5);
  for (let stop = 1; stop <= total; stop += 1) {
    world.store.clear();
    await storeLegacy(item, alice, bob);
    let count = 0;
    world.fault = () => { if ((count += 1) === stop) throw new Error("connection lost"); };
    await inbox.migrateCommerceInboxRecord(envelope(item), { apply: true }).catch(() => {});
    world.fault = null;
    // A crashed process leaves its lock until it expires.
    for (const name of [...world.store.keys()]) if (name.includes("-lock:")) world.store.delete(name);
    const outcome = await migrate(item, { apply: true });
    assert.ok(["encrypt", "current"].includes(outcome), `step ${stop}`);
    assert.equal((await list(alice)).items[0].content, item.content, `step ${stop}`);
    assert.equal(wholeStore().includes(CANARY), false, `step ${stop}`);
  }
});

test("a sync interrupted at any step never leaves text without an owner", async () => {
  const item = await agreement(alice, bob);
  for (let stop = 1; stop <= 40; stop += 1) {
    world.store.clear();
    let count = 0;
    world.fault = () => { if ((count += 1) === stop) throw new Error("connection lost"); };
    await sync(alice, item).catch(() => {});
    world.fault = null;
    assert.equal(wholeStore().includes(CANARY), false);
    if (world.store.has(envelope(item))) {
      for (const who of [alice, bob]) {
        assert.ok(mentions(world.store.get(index(who)).json, item), `step ${stop}`);
      }
    }
  }
});

test("deleting an unsigned agreement: the author's deletion erases it for both", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "erased" });
  assert.equal(world.store.has(envelope(item)), false);
  for (const who of [alice, bob]) {
    assert.equal(world.store.has(index(who)), false);
    assert.equal((await list(who)).items.length, 0);
  }
});

test("deleting a signed agreement ends the caller's access; the last deletion erases it", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "released" });
  assert.equal((await list(alice)).items.length, 0);
  assert.equal((await list(bob)).items.length, 1);

  // A later sync by the other party does not bring it back for Alice.
  await sync(bob, item);
  assert.equal((await list(alice)).items.length, 0);
  // Not even if her index still lists it.
  world.store.set(index(alice), world.store.get(index(bob)));
  assert.equal((await list(alice)).items.length, 0);

  assert.deepEqual(await (await drop(bob, item)).json(), { outcome: "erased" });
  assert.equal(world.store.has(envelope(item)), false);
});

test("a party that syncs again gets its copy back", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  await drop(alice, item);
  await sync(alice, item);
  assert.equal((await list(alice)).items.length, 1);
});

test("a signature that only the chain knows keeps the signer's copy", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.chain.get(item.agreementId).sigB = signature(bob.wallet, item);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "released" });
  assert.equal((await list(bob)).items.length, 1);
});

test("if the chain cannot be asked, the other party's copy is kept", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.chainDown = true;
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "released" });
  assert.equal((await list(alice)).items.length, 0);
  assert.equal((await list(bob)).items.length, 1);
});

test("account deletion erases texts, across every wallet of the account", async () => {
  const second = person("alice-second");
  const mine = await agreement(alice, bob);
  const other = await agreement(second, bob);
  const signed = await agreement(alice, bob, { signedByB: true });
  await sync(alice, mine);
  await sync(alice, signed);
  await sync(second, other);
  alice.identity.embeddedWallet = second.wallet;

  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal(world.store.has(envelope(mine)), false);
  assert.equal(world.store.has(envelope(other)), false);
  assert.equal(world.store.has(index(alice)), false);
  assert.equal(world.store.has(index(second)), false);
  assert.deepEqual(world.deletedUsers, [alice.identity.userId]);
  const kept = await list(bob);
  assert.deepEqual(kept.items.map((item) => item.agreementAddress), [signed.agreementAddress]);
  assert.equal((await list(alice)).items.length, 0);

  assert.equal((await deleteAccount(bob)).status, 204);
  assert.equal(leftOver().length, 0);
});

test("account deletion also erases unencrypted records, with the inbox off and no key", async () => {
  const item = await agreement(alice, bob);
  await storeLegacy(item, alice, bob);
  process.env.PPV_COMMERCE_INBOX_ENABLED = "false";
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal(wholeStore().includes(CANARY), false);
});

test("if storage fails, the account stays and the deletion can be repeated", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.fault = (operation, name) => {
    if (operation === "del" && name === envelope(item)) throw new Error("connection lost");
  };
  assert.equal((await deleteAccount(alice)).status, 500);
  assert.deepEqual(world.deletedUsers, []);
  world.fault = null;
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal(world.store.has(envelope(item)), false);
  assert.deepEqual(world.deletedUsers, [alice.identity.userId]);
});

test("a restored backup opens with its key and with no other", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const backup = new Map(world.store);
  assert.equal([...backup.values()].some((entry) => entry.json.includes(CANARY)), false);
  world.store.clear();
  assert.equal((await list(alice)).items.length, 0);
  for (const [name, value] of backup) world.store.set(name, value);
  assert.equal((await list(alice)).items[0].content, item.content);
  process.env.PPV_INBOX_ENCRYPTION_KEYS = K2;
  assert.equal((await list(alice)).items.length, 0);
  assert.equal((await list(alice)).unreadable, 1);
});

test("a full index refuses a new agreement instead of dropping an old one", async () => {
  const item = await agreement(alice, bob);
  const addresses = Array.from({ length: 1_024 }, (_, n) => `synthetic-${n}`);
  world.store.set(index(bob), { json: JSON.stringify({ schemaVersion: 1, addresses }), expiresAt: null });
  assert.equal((await sync(alice, item)).status, 409);
  assert.equal(world.store.has(envelope(item)), false);
  assert.equal(JSON.parse(world.store.get(index(bob)).json).addresses.length, 1_024);
});

test("text, keys, wallets and addresses stay out of logs and error answers", async () => {
  const item = await agreement(alice, bob);
  const answers = [];
  const keep = async (response) => answers.push(await response.text());
  await sync(alice, item);
  await keep(await call(route.POST, alice, { method: "POST", body: `${CANARY} not json` }));
  await keep(await sync(alice, item, { content: JSON.stringify({ body: `${CANARY}!` }) }));
  await keep(await sync(mallory, item));
  overwrite(item, (record) => ({ ...record, state: "cancelled" }));
  await list(alice);
  world.fault = (operation, name) => {
    if (operation === "set" && name === envelope(item)) {
      // The hosted Redis client puts the whole command into its error text.
      throw new Error(`command was: ["set","${name}",${JSON.stringify(item.content)}]`);
    }
  };
  await keep(await sync(alice, item));
  world.fault = null;
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  await keep(await sync(alice, item));
  await deleteAccount(alice);

  const text = [...logs, ...answers].join("\n");
  assert.ok(logs.some((line) => line.includes("ppv_commerce_inbox_unreadable")));
  for (const secret of [CANARY, K1.slice(3), alice.wallet, bob.wallet, item.agreementAddress, alice.identity.userId]) {
    assert.equal(text.includes(secret), false, secret);
  }
});

test("parallel syncs and deletions end in a consistent state", async () => {
  const items = await Promise.all(Array.from({ length: 6 }, () => agreement(alice, bob, { signedByB: true })));
  await Promise.all(items.map((item) => inbox.syncCommerceInboxAgreement({
    userId: alice.identity.userId, authority: alice.wallet, partyA: item.partyA, agreementIdHex: item.agreementId, content: item.content, terms: item.terms,
  })));
  assert.equal((await list(alice)).items.length, 6);
  await Promise.all(items.flatMap((item) => [
    inbox.releaseCommerceInboxAgreement(alice.wallet, item.agreementAddress),
    inbox.releaseCommerceInboxAgreement(bob.wallet, item.agreementAddress),
  ]));
  assert.deepEqual(leftOver(), []);
});

test("a deletion during the other party's sync is not undone by it", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  let paused = false;
  world.fault = async (operation, name) => {
    if (operation === "set" && name === envelope(item) && !paused) {
      paused = true;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const syncing = sync(bob, item);
  while (!paused) await new Promise((resolve) => setImmediate(resolve));
  const deleting = drop(alice, item);
  assert.equal((await syncing).status, 200);
  assert.deepEqual(await (await deleting).json(), { outcome: "released" });
  assert.deepEqual(stored(item).releasedBy, [alice.wallet]);
  assert.equal((await list(alice)).items.length, 0);
});

test("a single deletion works with the inbox off and without a key", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  process.env.PPV_COMMERCE_INBOX_ENABLED = "false";
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "erased" });
});

test("an answer about one version does not decide about the next", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  let asked;
  const asking = new Promise((resolve) => { asked = resolve; });
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  world.chainPause = async () => { asked(); await answered; };
  const dropping = drop(alice, item);
  await asking;
  world.chainPause = null;
  // Revised and stored by Alice; Bob's signature of it is only on chain.
  const revised = { ...world.chain.get(item.agreementId), version: 2 };
  world.chain.set(item.agreementId, revised);
  await sync(alice, item);
  revised.sigB = signature(bob.wallet, revised);
  answer();
  assert.deepEqual(await (await dropping).json(), { outcome: "released" });
  assert.equal((await list(bob)).items.length, 1);
});

test("deletion is limited per user", async () => {
  const answers = [];
  for (let n = 0; n < 17; n += 1) answers.push((await drop(alice, { agreementAddress: address() })).status);
  assert.deepEqual([answers[15], answers[16]], [404, 429]);
  assert.equal((await call(route.DELETE, bob, { method: "DELETE", query: "?agreement=../../x" })).status, 400);
});

test("crypto: a sealed text opens only with its own context", () => {
  const ring = crypto.readInboxKeyring(K1);
  const sealed = crypto.sealText(ring, CANARY, "a");
  assert.equal(crypto.openText(ring, sealed, "a"), CANARY);
  assert.throws(() => crypto.openText(ring, sealed, "b"), { code: "INTEGRITY_FAILURE", message: "INTEGRITY_FAILURE" });
  assert.throws(() => crypto.openText(ring, { ...sealed, keyId: "k9" }, "a"), { code: "KEY_UNKNOWN" });
});

test("the key is never named in a browser variable", async () => {
  const { readFileSync } = await import("node:fs");
  const env = readFileSync(here("../../../.env.example"), "utf8");
  assert.match(env, /^PPV_INBOX_ENCRYPTION_KEYS=$/m);
  assert.doesNotMatch(env, /NEXT_PUBLIC_[A-Z_]*INBOX/);
});

test("account deletion covers wallets the cached identity does not know", async () => {
  const second = address();
  alice.identity.more = [second];
  const item = await agreement(bob, { wallet: second });
  await sync(bob, item);
  world.chain.get(item.agreementId).sigB = null;
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.deepEqual(stored(item).releasedBy, [second]);
  assert.equal(world.store.has(getPrivateStorageKey("ppv-commerce-inbox-index", second)), false);
});

test("a wallet that moved to another account is not touched by its old account", async () => {
  await call(account.GET, alice);
  const moved = alice.wallet;
  alice.identity.verifiedWallet = address();
  const carol = person("carol");
  carol.identity.verifiedWallet = moved;
  carol.wallet = moved;
  const item = await agreement(carol, bob);
  await sync(carol, item);
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal((await list(carol)).items.length, 1);
});

test("an earlier wallet that no account holds is cleared as well", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  await call(account.GET, alice);
  alice.identity.verifiedWallet = address();
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal(world.store.has(envelope(item)), false);
});

test("if the login provider cannot name the wallets, nothing is deleted", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.privyDown = true;
  assert.equal((await deleteAccount(alice)).status, 500);
  assert.deepEqual(world.deletedUsers, []);
  assert.equal((await list(alice)).items.length, 1);
});

test("the caller's own sync, paused at any step, leaves nothing after account deletion", async () => {
  for (let stop = 1; stop <= 40; stop += 1) {
    world.store.clear();
    world.deletedUsers.length = 0;
    const item = await agreement(alice, bob);
    let count = 0;
    let resume;
    const gate = new Promise((resolve) => { resume = resolve; });
    let reached;
    const paused = new Promise((resolve) => { reached = resolve; });
    let active = true;
    world.fault = async () => {
      if (active && (count += 1) === stop) {
        active = false;
        reached();
        await gate;
      }
    };
    const syncing = sync(alice, item);
    await Promise.race([paused, syncing]);
    if (active) { world.fault = null; assert.ok(stop > 15); return; }
    const deleting = deleteAccount(alice);
    await new Promise((resolve) => setTimeout(resolve, 5));
    resume();
    await syncing;
    let status = (await deleting).status;
    // Busy is allowed; success with text left is not.
    if (status === 500) status = (await deleteAccount(alice)).status;
    assert.equal(status, 204, `step ${stop}`);
    assert.deepEqual(leftOver(), [], `step ${stop}`);
  }
});

test("after account deletion nothing is kept for it, also if the other party stores again", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  await deleteAccount(alice);
  assert.equal((await sync(bob, item)).status, 200);
  assert.deepEqual(stored(item).releasedBy, [alice.wallet]);
  const again = await agreement(alice, bob);
  assert.equal((await sync(bob, again)).status, 200);
  assert.equal((await list(alice)).items.length, 0);
  assert.equal((await deleteAccount(bob)).status, 204);
  assert.deepEqual(leftOver(), []);
});

test("a wallet that returns with a new account can use the inbox again", async () => {
  await deleteAccount(alice);
  const item = await agreement(alice, bob);
  let written = false;
  world.fault = (operation, name) => { written ||= operation === "set" && name === envelope(item); };
  assert.equal((await sync(alice, item)).status, 409);
  assert.equal(written, false);
  world.fault = null;
  alice.identity.userId = "did:privy:alice-again";
  assert.equal((await list(alice)).items.length, 0);
  assert.equal((await sync(alice, item)).status, 200);
  assert.equal((await list(alice)).items.length, 1);
});

test("a party keeps a revision it wrote", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const record = world.chain.get(item.agreementId);
  const content = JSON.stringify({ title: "Revised", body: "by Bob" });
  Object.assign(record, {
    version: 2, sigA: null, sigB: null,
    contentHash: await hashDocumentHexV1(JSON.parse(content)),
  });
  assert.equal((await sync(bob, { ...item, content })).status, 200);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "released" });
  assert.equal((await list(bob)).items[0].content, content);
  assert.deepEqual(await (await drop(bob, item)).json(), { outcome: "erased" });
});

test("the writer of a revision can erase it when the other party did nothing with it", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  Object.assign(world.chain.get(item.agreementId), { version: 2, sigA: null, sigB: null });
  await sync(bob, item);
  assert.deepEqual(await (await drop(bob, item)).json(), { outcome: "erased" });
  assert.equal((await list(alice)).items.length, 0);
});

test("a new version reaches a party that gave up the old one", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  await drop(bob, item);
  Object.assign(world.chain.get(item.agreementId), { version: 2, state: "pending", sigB: null });
  await sync(alice, item);
  assert.equal((await list(bob)).pendingIncoming, 1);
});

test("an older revision without a known writer is kept for the other party", async () => {
  const item = await agreement(alice, bob);
  Object.assign(item, { version: 2, sigA: null });
  Object.assign(world.chain.get(item.agreementId), { version: 2, sigA: null });
  await storeLegacy(item, alice, bob);
  assert.equal(await migrate(item, { apply: true }), "encrypt");
  // A later sync by one party does not turn "not known" into "not Bob".
  await sync(alice, item);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "released" });
  assert.equal((await list(bob)).items.length, 1);
});

test("an agreement the chain does not know was not signed", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.chain.delete(item.agreementId);
  assert.deepEqual(await (await drop(alice, item)).json(), { outcome: "erased" });
});

test("a slow chain does not hold the lock, and a changed record is judged again", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  let asked;
  const asking = new Promise((resolve) => { asked = resolve; });
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  world.chainPause = async () => { asked(); await answered; };
  const dropping = drop(alice, item);
  await asking;
  world.chainPause = null;
  const signed = signature(bob.wallet, item);
  world.chain.set(item.agreementId, { ...world.chain.get(item.agreementId), sigB: signed, state: "executed" });
  assert.equal((await sync(bob, item)).status, 200);
  answer();
  assert.deepEqual(await (await dropping).json(), { outcome: "released" });
  assert.equal((await list(bob)).items[0].state, "executed");
  assert.equal((await list(alice)).items.length, 0);
});

test("migration takes the facts from the chain, not from the readable record", async () => {
  const item = await agreement(alice, bob);
  await storeLegacy({ ...item, state: "executed", sigB: signature(bob.wallet, item) }, alice, bob);
  assert.equal(await migrate(item, { apply: true }), "encrypt");
  const seen = (await list(alice)).items[0];
  assert.deepEqual([seen.state, seen.sigB], ["pending", null]);
});

test("migration leaves a readable record alone that the chain does not confirm", async () => {
  const absent = await agreement(alice, bob);
  const revised = await agreement(alice, bob);
  const swapped = await agreement(alice, bob);
  for (const item of [absent, revised]) await storeLegacy(item, alice, bob);
  await storeLegacy({ ...swapped, partyB: mallory.wallet }, alice, mallory);
  world.chain.delete(absent.agreementId);
  world.chain.get(revised.agreementId).version = 2;
  for (const item of [absent, revised, swapped]) {
    assert.equal(await migrate(item, { apply: true }), "unverified");
    assert.equal(stored(item).schemaVersion, 1);
  }
  world.chainDown = true;
  await assert.rejects(migrate(revised, { apply: true }));
  world.chainDown = false;
  assert.equal(await migrate(absent, { apply: true, acceptUnverified: true }), "encrypt");
  assert.equal(stored(absent).schemaVersion, 2);
});

test("migration repairs the lists of records that are already encrypted", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  world.store.delete(index(alice));
  assert.equal(await migrate(item, { apply: false }), "reindex");
  assert.equal(world.store.has(index(alice)), false);
  assert.equal(await migrate(item, { apply: true }), "reindex");
  assert.equal(await migrate(item, { apply: true }), "current");
  assert.equal((await list(alice)).items.length, 1);

  // Not for a party that gave up its copy.
  await drop(alice, item);
  assert.equal(await migrate(item, { apply: true }), "current");
  assert.equal(world.store.has(index(alice)), false);
});

test("access of parties without an account ends; others lose nothing", async () => {
  const gone = { wallet: address() };
  const invited = { wallet: address() };
  const cases = {
    both: [await agreement(alice, bob), "kept"],
    waiting: [await agreement(alice, invited), "kept"],
    lost: [await agreement(gone, invited), "erased"],
    authorGone: [await agreement(gone, bob), "erased"],
    signedByBob: [await agreement(gone, bob, { signedByB: true }), "released"],
    signerGone: [await agreement(alice, gone, { signedByB: true }), "released"],
    allGone: [await agreement(gone, { wallet: address() }, { signedByB: true }), "erased"],
  };
  for (const [item] of Object.values(cases)) {
    await storeLegacy(item, { wallet: item.partyA }, { wallet: item.partyB });
  }
  assert.equal(await migrate(cases.lost[0], { apply: true }), "encrypt");
  // Needs neither the switch nor a key.
  process.env.PPV_COMMERCE_INBOX_ENABLED = "false";
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  const { findWalletOwner } = await import("./test-support/privy-double.mjs");
  const hasAccount = async (wallet) => (await findWalletOwner(wallet)) !== null;
  const sweep = (item, apply) => inbox.endAbsentPartiesAccess(envelope(item), hasAccount, { apply });
  for (const [name, [item, expected]] of Object.entries(cases)) {
    const before = world.store.get(envelope(item)).json;
    assert.equal(await sweep(item, false), expected === "kept" ? "kept" : "affected", name);
    assert.equal(world.store.get(envelope(item)).json, before, name);
    assert.equal(await sweep(item, true), expected, name);
    assert.equal(world.store.has(envelope(item)), expected !== "erased", name);
    assert.equal(await sweep(item, true), expected === "erased" ? "missing" : "kept", name);
  }
  world.privyDown = true;
  await assert.rejects(sweep(cases.both[0], true));
  assert.ok(world.store.has(envelope(cases.both[0])));
});

test("an account deletion undone by a restored backup is repeated by the sweep", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  const backup = new Map(world.store);
  await deleteAccount(alice);
  assert.equal((await list(bob)).items.length, 0);
  world.store.clear();
  for (const [name, value] of backup) world.store.set(name, value);
  assert.equal((await list(bob)).items.length, 1);
  const { findWalletOwner } = await import("./test-support/privy-double.mjs");
  assert.equal(await inbox.endAbsentPartiesAccess(envelope(item), async (w) => (await findWalletOwner(w)) !== null, { apply: true }), "erased");
  assert.equal((await list(bob)).items.length, 0);
});

test("a failed account deletion does not cost the account later agreements", async () => {
  const kept = await agreement(bob, alice, { signedByB: true });
  await sync(bob, kept);
  world.deleteUserFails = true;
  assert.equal((await deleteAccount(alice)).status, 500);
  world.deleteUserFails = false;
  const later = await agreement(bob, alice, { signedByB: true });
  assert.equal((await sync(bob, later)).status, 200);
  // The login provider may still complete the deletion, so it stays closed first.
  assert.equal((await sync(alice, later)).status, 409);
  wait(11 * MINUTE);
  assert.deepEqual((await list(alice)).items.map((i) => i.agreementAddress), [later.agreementAddress]);
  assert.equal((await sync(alice, await agreement(alice, bob))).status, 200);
  // Alice still counts as a party that keeps what she signed.
  assert.deepEqual(await (await drop(bob, later)).json(), { outcome: "released" });
});

test("agreements sent while a wallet had no account are there when it returns", async () => {
  await deleteAccount(alice);
  const item = await agreement(bob, alice);
  assert.equal((await sync(bob, item)).status, 200);
  alice.identity.userId = "did:privy:alice-again";
  assert.equal((await list(alice)).pendingIncoming, 1);
});

test("a wallet's copy is kept after it returned, even before it opened the inbox", async () => {
  await deleteAccount(alice);
  const back = person("alice-back");
  back.identity.verifiedWallet = alice.wallet;
  const item = await agreement(bob, alice, { signedByB: true });
  await sync(bob, item);
  assert.deepEqual(await (await drop(bob, item)).json(), { outcome: "released" });
  assert.equal((await list(back)).items.length, 1);

  // The same while the login provider cannot say.
  await deleteAccount(back);
  const other = await agreement(bob, alice, { signedByB: true });
  await sync(bob, other);
  world.privyDown = true;
  assert.deepEqual(await (await drop(bob, other)).json(), { outcome: "released" });
});

test("a second account on the same wallet is closed out when it is deleted too", async () => {
  await deleteAccount(alice);
  alice.identity.userId = "did:privy:alice-second";
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal((await sync(alice, await agreement(alice, bob))).status, 409);
  assert.deepEqual(leftOver(), []);
});

test("a second deletion request cannot reopen the inbox for the first one's account", async () => {
  const mark = getPrivateStorageKey("ppv-commerce-inbox-departed", alice.wallet);
  let second;
  world.beforeDeleteUser = async () => {
    world.beforeDeleteUser = null;
    second = await deleteAccount(alice);
  };
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.equal(second.status, 409);
  assert.ok(world.store.has(mark));
});

test("if the account is gone although its deletion reported an error, that is a success", async () => {
  const mark = getPrivateStorageKey("ppv-commerce-inbox-departed", alice.wallet);
  world.afterDeleteUser = () => { throw new Error("connection lost"); };
  assert.equal((await deleteAccount(alice)).status, 204);
  assert.ok(world.store.has(mark));
  assert.equal((await sync(alice, await agreement(alice, bob))).status, 409);
});

test("a failed deletion can be repeated at once", async () => {
  world.deleteUserFails = true;
  assert.equal((await deleteAccount(alice)).status, 500);
  assert.equal([...world.store.keys()].some((name) => name.includes("delete-lock")), false);
  world.deleteUserFails = false;
  assert.equal((await deleteAccount(alice)).status, 204);
});

test("the mark of a deleted account ends, and is not made for people who never used the inbox", async () => {
  const mark = getPrivateStorageKey("ppv-commerce-inbox-departed", alice.wallet);
  await deleteAccount(alice);
  const days = (world.store.get(mark).expiresAt - Date.now()) / 86_400_000;
  assert.ok(days > 364 && days <= 365);
  process.env.PPV_COMMERCE_INBOX_ENABLED = "false";
  await deleteAccount(bob);
  assert.equal(world.store.has(mark.replace(/[0-9a-f]{64}$/, "")), false);
  assert.equal([...world.store.keys()].filter((name) => name.includes("-departed:")).length, 1);
});

test("a late sync does not replace a newer version or state", async () => {
  const item = await agreement(alice, bob);
  const old = { ...world.chain.get(item.agreementId) };
  for (const newer of [{ version: 2 }, { state: "executed", sigB: signature(bob.wallet, item) }]) {
    world.store.clear();
    world.chain.set(item.agreementId, { ...old, ...newer });
    assert.equal((await sync(bob, item)).status, 200);
    const before = world.store.get(envelope(item)).json;
    world.chain.set(item.agreementId, old);
    const late = await sync(alice, item);
    assert.deepEqual([late.status, (await late.json()).code], [409, "COMMERCE_INBOX_STALE"]);
    assert.equal(world.store.get(envelope(item)).json, before);
  }
});

test("failed tries do not use up the daily number", async () => {
  const item = await agreement(alice, bob);
  const args = { userId: alice.identity.userId, authority: alice.wallet, partyA: item.partyA, agreementIdHex: item.agreementId, content: item.content, terms: item.terms };
  world.fault = (operation, name) => { if (operation === "set" && name === envelope(item)) throw new Error("connection lost"); };
  for (let n = 0; n < 25; n += 1) {
    await assert.rejects(inbox.syncCommerceInboxAgreement(args), { message: "connection lost" });
  }
  world.fault = null;
  await inbox.syncCommerceInboxAgreement(args);
  assert.equal((await list(bob)).items.length, 1);
});

test("a record the chain does not confirm can be erased, one by one", async () => {
  const item = await agreement(alice, bob);
  await storeLegacy(item, alice, bob);
  world.chain.delete(item.agreementId);
  assert.equal(await migrate(item, { apply: false, eraseUnverified: true }), "unverified");
  assert.ok(world.store.has(envelope(item)));
  await migrate(item, { apply: true, eraseUnverified: true });
  assert.deepEqual(leftOver(), []);
});

test("one sender cannot fill another wallet's inbox in a day", async () => {
  let last;
  for (let n = 0; n < 21; n += 1) {
    const item = await agreement(mallory, bob);
    const args = { userId: mallory.identity.userId, authority: mallory.wallet, partyA: item.partyA, agreementIdHex: item.agreementId, content: item.content, terms: item.terms };
    last = await inbox.syncCommerceInboxAgreement(args).then(() => args, (error) => error);
    if (n === 0) {
      // Storing it again does not count, on this day or a later one.
      for (const name of [...world.store.keys()]) if (name.includes("-counted:")) world.store.delete(name);
      await inbox.syncCommerceInboxAgreement(args);
    }
  }
  assert.equal(last.code, "COMMERCE_INBOX_SENDER_LIMIT");
  assert.equal((await list(bob)).items.length, 20);
  assert.equal((await sync(alice, await agreement(alice, bob))).status, 200);
});

test("the list says how many entries it leaves out", async () => {
  const addresses = Array.from({ length: 70 }, (_, n) => `synthetic-${n}`);
  world.store.set(index(bob), { json: JSON.stringify({ schemaVersion: 1, addresses }), expiresAt: null });
  assert.equal((await list(bob)).notShown, 6);
});

test("a full inbox is cleared in few steps", async () => {
  const items = await Promise.all(Array.from({ length: 200 }, () => agreement(mallory, bob)));
  for (const item of items) {
    const { agreementId, ...metadata } = item;
    world.store.set(envelope(item), { json: JSON.stringify({ schemaVersion: 1, ...metadata, agreementIdHex: agreementId, title: "x", inboxUpdatedAt: "2026-12-01T00:00:00.000Z" }), expiresAt: null });
  }
  world.store.set(index(bob), { json: JSON.stringify({ schemaVersion: 1, addresses: items.map((i) => i.agreementAddress) }), expiresAt: null });
  let running = 0;
  let most = 0;
  let steps = 0;
  world.fault = async (_, name) => {
    if (!name.includes("ppv-commerce-inbox")) return;
    steps += 1;
    most = Math.max(most, (running += 1));
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
  };
  assert.equal((await deleteAccount(bob)).status, 204);
  assert.ok(most >= 8 && most <= 16, `parallel ${most}`);
  assert.ok(steps < 200 * 8, `steps ${steps}`);
  assert.ok(items.every((item) => stored(item).releasedBy.includes(bob.wallet)));
});

test("a deletion that fails before the login provider is asked reopens the inbox at once", async () => {
  const item = await agreement(alice, bob);
  await sync(alice, item);
  world.fault = (operation, name) => {
    if (operation === "del" && name === envelope(item)) throw new Error("storage lost");
  };
  assert.equal((await deleteAccount(alice)).status, 500);
  world.fault = null;
  assert.equal((await sync(alice, item)).status, 200);
});

test("a deletion that completes after it reported an error leaves nothing of a sync under way", async () => {
  let complete;
  for (let stop = 1; ; stop += 1) {
    world.store.clear();
    world.deletedUsers.length = 0;
    complete = null;
    world.deleteUserLate = (done) => { complete = done; };
    const item = await agreement(alice, bob);
    let count = 0;
    let resume;
    const gate = new Promise((resolve) => { resume = resolve; });
    let reached;
    const paused = new Promise((resolve) => { reached = resolve; });
    let active = true;
    world.fault = async () => {
      if (active && (count += 1) === stop) {
        active = false;
        reached();
        await gate;
      }
    };
    const syncing = sync(alice, item);
    await Promise.race([paused, syncing]);
    if (active) { assert.ok(stop > 15); break; }
    // As far as it gets while the sync stands still; it may wait for a lock.
    const deleting = deleteAccount(alice);
    await Promise.race([deleting, new Promise((resolve) => setTimeout(resolve, 40))]);
    resume();
    await syncing;
    assert.equal((await deleting).status, 500, `step ${stop}`);
    if (!complete) await deleteAccount(alice);
    complete();
    assert.deepEqual(leftOver(), [], `step ${stop}`);
  }
});

test("a session that outlived its account cannot use the inbox after the first minutes", async () => {
  await deleteAccount(alice);
  wait(30 * MINUTE);
  assert.equal((await sync(alice, await agreement(alice, bob))).status, 409);
  assert.deepEqual(leftOver(), []);
});

/** A text stored for a deleted account: its sync died before the last check. */
async function orphan(who, item) {
  await sync(who, item);
  const kept = [envelope(item), index(alice), index(bob), index(mallory)].map((name) => [name, world.store.get(name)]);
  assert.equal((await deleteAccount(who)).status, 204);
  for (const [name, value] of kept) if (value) world.store.set(name, value);
}
const clean = (options = {}) => inbox.cleanUpDeletedAccounts({ apply: true, ...options });
const counts = (report) => Object.fromEntries(Object.entries(report).filter(([, value]) => value));

test("cleanup erases a text left for a deleted account, once, without key or switch", async () => {
  const item = await agreement(alice, bob);
  await orphan(alice, item);
  process.env.PPV_COMMERCE_INBOX_ENABLED = "false";
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  assert.deepEqual(counts(await clean()), { waiting: 1 });
  assert.equal(leftOver().length, 3);
  wait(16 * MINUTE);
  const before = wholeStore();
  assert.deepEqual(counts(await clean({ apply: false })), { affected: 1 });
  assert.equal(wholeStore(), before);
  assert.deepEqual(counts(await clean()), { affected: 1, erased: 1 });
  assert.deepEqual(leftOver(), []);
  assert.deepEqual(counts(await clean()), { clean: 1 });
});

test("cleanup leaves the other party the copy it signed", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await orphan(alice, item);
  wait(16 * MINUTE);
  assert.deepEqual(counts(await clean()), { affected: 1, released: 1 });
  assert.equal((await list(bob)).items[0].content, item.content);
  assert.deepEqual(counts(await clean()), { clean: 1 });
});

test("cleanup never touches a wallet that has an account or is used again", async () => {
  // A deletion that failed for good: the account is still there.
  const item = await agreement(alice, bob);
  world.deleteUserFails = true;
  await orphan(alice, item).catch(() => {});
  world.deleteUserFails = false;
  await sync(bob, item);
  wait(16 * MINUTE);
  assert.equal((await sync(alice, item)).status, 200);
  assert.deepEqual(counts(await clean()), { held: 1 });
  // Then the wallet is unlinked. No account holds it, but nobody asked for a deletion since.
  alice.identity.verifiedWallet = address();
  assert.deepEqual(counts(await clean()), { held: 1 });
  assert.equal((await list(bob)).items.length, 1);

  // A deleted account whose wallet came back with a new one.
  world.store.clear();
  const other = await agreement(bob, mallory, { signedByB: true });
  await orphan(mallory, other);
  mallory.identity.userId = "did:privy:mallory-again";
  wait(16 * MINUTE);
  assert.deepEqual(counts(await clean()), { held: 1 });
  assert.equal((await list(mallory)).items.length, 1);
});

test("cleanup stops for a wallet that gets an account while it runs", async () => {
  const items = [await agreement(alice, bob), await agreement(alice, bob)];
  for (const item of items) await sync(alice, item);
  const second = world.store.get(envelope(items[1]));
  await orphan(alice, items[0]);
  world.store.set(envelope(items[1]), second);
  for (const item of items) assert.ok(world.store.has(envelope(item)));
  world.store.set(index(alice), { json: JSON.stringify({ schemaVersion: 1, addresses: items.map((i) => i.agreementAddress) }), expiresAt: null });
  wait(16 * MINUTE);
  world.fault = (operation, name) => {
    if (operation === "del" && name.includes("inbox-envelope")) alice.identity.userId = "did:privy:alice-again";
  };
  assert.deepEqual(counts(await clean()), { held: 1, erased: 1 });
  world.fault = null;
  assert.equal((await list(alice)).items.length, 1);
});

test("cleanup erases nothing while the login provider cannot say, and tries again", async () => {
  await orphan(alice, await agreement(alice, bob));
  wait(16 * MINUTE);
  world.privyDown = true;
  assert.deepEqual(counts(await clean()), { failed: 1 });
  assert.equal(leftOver().length, 3);
  world.privyDown = false;
  assert.deepEqual(counts(await clean()), { affected: 1, erased: 1 });
});

test("cleanup interrupted at every storage step can be finished", async () => {
  for (let stop = 0; ; stop += 1) {
    world.store.clear();
    world.deletedUsers.length = 0;
    Date.now = realNow;
    await orphan(alice, await agreement(alice, bob));
    wait(16 * MINUTE);
    let seen = 0;
    world.fault = () => { if (seen++ >= stop) throw new Error("storage lost"); };
    const report = await clean().catch(() => null);
    world.fault = null;
    if (report && !report.failed && seen <= stop) break;
    wait(MINUTE); // locks of a dead process run out
    assert.equal((await clean()).failed, 0, `step ${stop}`);
    assert.deepEqual(leftOver(), [], `step ${stop}`);
    assert.ok(stop < 100);
  }
});

test("two cleanups and a sync of the other party at once end consistent", async () => {
  const item = await agreement(alice, bob);
  await orphan(alice, item);
  wait(16 * MINUTE);
  const [one, two, saved] = await Promise.all([clean(), clean(), sync(bob, item)]);
  assert.equal(one.failed + two.failed, 0);
  assert.equal(saved.status, 200);
  await clean();
  // What Bob stored after the cleanup waits for a wallet that returns; nothing of Alice's is left.
  if (world.store.has(envelope(item))) {
    const { releasedBy, syncedBy } = stored(item);
    assert.ok(releasedBy.includes(alice.wallet) || !syncedBy.includes(alice.wallet));
  }
  assert.equal((await list(bob)).items.length, world.store.has(envelope(item)) ? 1 : 0);
});

test("the cleanup list names nobody, is worked off in parts and forgets", async () => {
  const people = Array.from({ length: 5 }, (_, n) => person(`p${n}`));
  for (const who of people) await deleteAccount(who);
  const queue = getPrivateStorageKey("ppv-commerce-inbox-cleanup", "queue");
  const text = world.store.get(queue).json;
  for (const who of people) {
    assert.equal(text.includes(who.wallet) || text.includes(who.identity.userId), false);
  }
  wait(16 * MINUTE);
  assert.deepEqual(counts(await clean({ limit: 2 })), { clean: 2, remaining: 3 });
  assert.equal((await clean()).clean, 5);
  wait(DAY);
  // Deleted again on the same day: that entry is new and stays.
  people[0].identity.userId = "did:privy:p0-again";
  await deleteAccount(people[0]);
  assert.deepEqual(counts(await clean()), { clean: 4, waiting: 1 });
  assert.equal(JSON.parse(world.store.get(queue).json).length, 1);
  wait(31 * DAY);
  assert.deepEqual(counts(await clean()), {});
});

test("a wallet cleanup still finds something for stays on the list", async () => {
  await orphan(alice, await agreement(alice, bob));
  wait(2 * DAY);
  assert.deepEqual(counts(await clean()), { affected: 1, erased: 1 });
  assert.deepEqual(counts(await clean()), { clean: 1 });
  assert.deepEqual(counts(await clean()), {});
});

test("cleanup leaves what the other party sent after the deletion", async () => {
  const before = await agreement(alice, bob);
  await orphan(alice, before);
  const invited = await agreement(bob, alice);
  const signed = await agreement(bob, alice, { signedByB: true });
  for (const item of [invited, signed]) assert.equal((await sync(bob, item)).status, 200);
  wait(16 * MINUTE);
  assert.deepEqual(counts(await clean()), { affected: 1, erased: 1 });
  alice.identity.userId = "did:privy:alice-again";
  assert.deepEqual(
    (await list(alice)).items.map((item) => item.agreementAddress).sort(),
    [invited.agreementAddress, signed.agreementAddress].sort(),
  );
});

test("cleanup acts only on the wallets that were confirmed", async () => {
  await orphan(alice, await agreement(alice, bob));
  const other = await agreement(mallory, bob);
  await orphan(mallory, other);
  wait(16 * MINUTE);
  const seen = [];
  await clean({ apply: false, onAffected: (name) => seen.push(name) });
  assert.deepEqual(seen.sort(), [index(alice), index(mallory)].sort());
  assert.deepEqual(counts(await clean({ only: new Set([index(alice)]) })), { affected: 2, erased: 1 });
  assert.ok(world.store.has(envelope(other)));
});

test("cleanup of a revision whose writer is unknown still ends the access", async () => {
  const item = await agreement(alice, bob);
  await orphan(alice, item);
  overwrite(item, (record) => ({ ...record, syncedBy: undefined }));
  wait(16 * MINUTE);
  assert.equal((await clean()).affected, 1);
});

test("a slow login provider does not hold the agreement's lock", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await sync(alice, item);
  world.deleteUserFails = true;
  await deleteAccount(alice);
  world.deleteUserFails = false;
  wait(11 * MINUTE);
  const lock = getPrivateStorageKey("ppv-commerce-inbox-agreement-lock", item.agreementAddress);
  let asked = 0;
  world.ownerPause = async () => {
    asked += 1;
    assert.equal(world.store.has(lock), false);
  };
  assert.equal((await sync(alice, item)).status, 200);
  assert.equal(asked, 1);
});

test("a deleted account's request does not count because someone else has the wallet now", async () => {
  await deleteAccount(alice);
  const carol = person("carol");
  carol.wallet = carol.identity.verifiedWallet = alice.wallet;
  await sync(bob, await agreement(bob, carol));
  wait(11 * MINUTE);
  assert.deepEqual((await inbox.listCommerceInbox(alice.wallet, alice.identity.userId)).items, []);
  assert.equal((await list(carol)).items.length, 1);
});

test("cleanup looks at one text of a wallet in use, and stops in time", async () => {
  world.deleteUserFails = true;
  for (const who of [alice, bob]) await deleteAccount(who);
  world.deleteUserFails = false;
  const items = [];
  for (let n = 0; n < 12; n += 1) items.push(await agreement(mallory, alice));
  for (const item of items) await sync(mallory, item);
  wait(16 * MINUTE);
  let reads = 0;
  world.fault = (operation, name) => { if (operation === "get" && name.includes("inbox-envelope")) reads += 1; };
  assert.equal((await clean()).held, 1);
  assert.equal(reads, 1);
  // The first wallet takes long; the second waits for the next run.
  let slow = true;
  world.fault = (operation, name) => {
    if (slow && operation === "get" && name === index(alice)) { slow = false; wait(MINUTE); }
  };
  const report = await clean();
  assert.deepEqual([report.held, report.remaining], [1, 1]);
});

test("cleanup keeps what it has done when a later wallet fails", async () => {
  await deleteAccount(alice);
  wait(1000);
  await deleteAccount(bob);
  wait(2 * DAY);
  world.fault = (operation, name) => { if (operation === "get" && name === index(bob)) throw new Error("storage lost"); };
  assert.deepEqual(counts(await clean()), { clean: 1, failed: 1 });
  world.fault = null;
  assert.deepEqual(queued().map((entry) => entry.index), [index(bob)]);
});

const queued = () => {
  const entry = world.store.get(getPrivateStorageKey("ppv-commerce-inbox-cleanup", "queue"));
  return entry ? JSON.parse(entry.json) : [];
};

test("a report leaves the cleanup list as it is", async () => {
  await deleteAccount(alice);
  wait(2 * DAY);
  assert.deepEqual(counts(await clean({ apply: false })), { clean: 1 });
  assert.equal(queued().length, 1);
});

test("deletions at the same time all get on the cleanup list", async () => {
  const people = Array.from({ length: 6 }, (_, n) => person(`q${n}`));
  await Promise.all(people.map(deleteAccount));
  assert.equal(queued().length, 6);
});

test("a wallet deleted again while cleanup finishes stays on the list", async () => {
  await deleteAccount(alice);
  wait(2 * DAY);
  world.fault = async (operation, name) => {
    if (operation !== "setIfAbsent" || !name.includes("inbox-cleanup-lock")) return;
    world.fault = null;
    alice.identity.userId = "did:privy:alice-again";
    assert.equal((await deleteAccount(alice)).status, 204);
  };
  assert.deepEqual(counts(await clean()), { clean: 1 });
  assert.equal(queued().length, 1);
  assert.ok(Date.now() - queued()[0].at < MINUTE);
});

test("an entry cleanup cannot finish is forgotten after a month, newer ones are not", async () => {
  await orphan(alice, await agreement(alice, bob));
  wait(20 * DAY);
  await deleteAccount(mallory);
  wait(11 * DAY);
  await deleteAccount(bob);
  assert.deepEqual(queued().map((entry) => entry.index), [index(mallory), index(bob)]);
});

test("a copy already given up is nothing to clean", async () => {
  const item = await agreement(alice, bob, { signedByB: true });
  await orphan(alice, item);
  overwrite(item, (record) => ({ ...record, releasedBy: [alice.wallet] }));
  const before = world.store.get(envelope(item)).json;
  wait(16 * MINUTE);
  assert.deepEqual(counts(await clean()), { clean: 1 });
  assert.equal(world.store.get(envelope(item)).json, before);
});

test("cleanup does not drop the entry of a text that is stored at that moment", async () => {
  const item = await agreement(alice, bob);
  await orphan(alice, item);
  const text = world.store.get(envelope(item));
  world.store.delete(envelope(item));
  wait(16 * MINUTE);
  const lock = getPrivateStorageKey("ppv-commerce-inbox-agreement-lock", item.agreementAddress);
  world.fault = (operation, name) => {
    if (operation === "setIfAbsent" && name === lock) world.store.set(envelope(item), text);
  };
  await clean();
  world.fault = null;
  assert.ok(world.store.has(index(alice)));
  assert.deepEqual(counts(await clean()), { affected: 1, erased: 1 });
});

test("a deletion that cannot be remembered for cleanup does not go ahead", async () => {
  world.fault = (operation, name) => {
    if (operation === "set" && name.includes("inbox-cleanup:")) throw new Error("storage lost");
  };
  assert.equal((await deleteAccount(alice)).status, 500);
  assert.deepEqual(world.deletedUsers, []);
});

test("the cleanup route is closed to others, off unless set, and says counts only", async () => {
  const get = (secret) =>
    cleanup.GET(new Request("https://app.gwapspot.com/api/ppv/commerce/inbox/cleanup", { headers: secret ? { authorization: `Bearer ${secret}` } : {} }));
  const item = await agreement(alice, bob);
  await orphan(alice, item);
  wait(16 * MINUTE);
  process.env.PPV_COMMERCE_INBOX_CLEANUP = "apply";
  assert.equal((await get()).status, 401);
  assert.equal((await get("wrong")).status, 401);
  delete process.env.CRON_SECRET;
  assert.equal((await get("undefined")).status, 401);
  process.env.CRON_SECRET = CRON;
  for (const value of [undefined, "", "true", "off"]) {
    if (value === undefined) delete process.env.PPV_COMMERCE_INBOX_CLEANUP;
    else process.env.PPV_COMMERCE_INBOX_CLEANUP = value;
    assert.deepEqual(await (await get(CRON)).json(), { ok: true, mode: "off" });
  }
  process.env.PPV_COMMERCE_INBOX_CLEANUP = "report";
  assert.equal((await (await get(CRON)).json()).affected, 1);
  assert.equal(leftOver().length, 3);
  process.env.PPV_COMMERCE_INBOX_CLEANUP = "apply";
  world.privyDown = true;
  assert.equal((await get(CRON)).status, 500);
  world.privyDown = false;
  world.fault = () => { throw new Error(`storage lost ${item.agreementAddress}`); };
  assert.equal((await get(CRON)).status, 500);
  world.fault = null;
  const done = await get(CRON);
  const answer = await done.text();
  assert.deepEqual([done.status, JSON.parse(answer).erased], [200, 1]);
  assert.deepEqual(leftOver(), []);
  const said = logs.join("\n") + answer;
  assert.ok(logs.length >= 2);
  for (const secret of [CANARY, alice.wallet, bob.wallet, item.agreementAddress, CRON]) {
    assert.equal(said.includes(secret), false);
  }
});

test("retention counts from the proven end and never touches a signed agreement", async () => {
  const seconds = (ms) => Math.floor(ms / 1_000);
  const now = Date.now();
  const long = seconds(now - 400 * DAY);
  const make = async (change, options) => {
    const item = await agreement(alice, bob, options);
    // Stored while it was open; the chain moved on, the stored copy did not.
    await sync(alice, item);
    Object.assign(world.chain.get(item.agreementId), change);
    return item;
  };
  const cases = {
    cancelledLongAgo: [await make({ state: "cancelled", cancelledAt: long }), "due"],
    cancelledLately: [await make({ state: "cancelled", cancelledAt: seconds(now - 300 * DAY), expiresAt: long }), "waiting"],
    lapsedLongAgo: [await make({ expiresAt: long }), "due"],
    lapsedLately: [await make({ expiresAt: seconds(now - DAY) }), "waiting"],
    open: [await make({ expiresAt: seconds(now + DAY), createdAt: long }), "active"],
    signed: [await make({ expiresAt: long, executedAt: long }, { signedByB: true }), "active"],
    otherAddress: [await make({ state: "cancelled", cancelledAt: long, agreementAddress: address() }), "unverified"],
  };
  delete process.env.PPV_INBOX_ENCRYPTION_KEYS;
  const run = (item, apply, days = 365) => inbox.eraseEndedCommerceInboxRecord(envelope(item), { apply, days });
  for (const [name, [item, expected]] of Object.entries(cases)) {
    assert.equal(world.store.get(envelope(item)).expiresAt, null, name);
    assert.equal(await run(item, false), expected, name);
    assert.ok(world.store.has(envelope(item)), name);
    assert.equal(await run(item, true), expected === "due" ? "erased" : expected, name);
    assert.equal(world.store.has(envelope(item)), expected !== "due", name);
    for (const who of [alice, bob]) {
      assert.equal(world.store.get(index(who)).json.includes(item.agreementAddress), expected !== "due", name);
    }
    assert.equal(await run(item, true), expected === "due" ? "missing" : expected, name);
  }
  world.chain.delete(cases.lapsedLately[0].agreementId);
  assert.equal(await run(cases.lapsedLately[0], true), "unverified");
  world.chainDown = true;
  await assert.rejects(run(cases.cancelledLately[0], true, 1));
  for (const days of [0, -1, 1.5, NaN, undefined]) await assert.rejects(run(cases.cancelledLately[0], true, days ?? null), RangeError);
  assert.ok(world.store.has(envelope(cases.cancelledLately[0])));
});
