import "server-only";

import { createHash, randomUUID } from "node:crypto";
import {
  checkDistributedRateLimit,
  getPrivateStorageKey,
  getWorkspaceRedis,
} from "../redis";
import { findWalletOwner } from "../privy-server";
import { hashDocumentHexV1 } from "../ppv-sdk/canonical";
import { PpvCommerceRequestError, readCommerceAgreement } from "./commerce.server";
import {
  InboxCryptoError,
  openText,
  readInboxKeyring,
  sealText,
  type InboxKeyring,
  type SealedText,
} from "./commerce-inbox-crypto";

// The shape sent to the browser, and of records written before encryption.
const SCHEMA_VERSION = 1 as const;
// The shape at rest since documents are encrypted.
const SEALED_SCHEMA_VERSION = 2 as const;
const MAX_LISTED_ITEMS = 64;
// Everything stored for a wallet stays in its index, so it can be deleted.
const MAX_INDEXED_ITEMS = 1_024;
const LOCK_TTL_SECONDS = 15;
const LOCK_ATTEMPTS = 24;
const LOCK_DELAY_MS = 40;
const MAX_DOCUMENT_CHARS = 20_000;
const CHAIN_TIMEOUT_MS = 5_000;
// New agreements one wallet may put into another wallet's inbox in a day.
const MAX_NEW_PER_SENDER_AND_DAY = 20;
const DAY_MS = 86_400_000;
const PURGE_BATCH = 16;
// Longer than any request that was under way when an account was deleted.
const DEPARTURE_WINDOW_MS = 10 * 60_000;
const DEPARTURE_TTL_SECONDS = 365 * 86_400;
// Longer than a late sync of a deleted account can take.
const CLEANUP_WAIT_MS = DEPARTURE_WINDOW_MS + 5 * 60_000;
// Looked at until a day has passed, forgotten after a month in any case.
const CLEANUP_DONE_MS = 86_400_000;
const CLEANUP_KEEP_MS = 30 * 86_400_000;
const CLEANUP_BATCH = 200;
// The route may run for 60 seconds. What is left waits for the next run.
const CLEANUP_TIME_MS = 35_000;

export class PpvCommerceInboxError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 400, message = code) {
    super(message);
    this.name = "PpvCommerceInboxError";
    this.code = code;
    this.status = status;
  }
}

export type CommerceInboxSignature = Readonly<{
  signer: string;
  versionSigned: number;
  contentHashSigned: string;
  termsHashSigned: string;
  signedAt: number;
}>;

export type CommerceInboxItem = Readonly<{
  schemaVersion: typeof SCHEMA_VERSION;
  agreementAddress: string;
  agreementIdHex: string;
  partyA: string;
  partyB: string;
  version: number;
  state: "pending" | "executed" | "cancelled";
  sigA: CommerceInboxSignature | null;
  sigB: CommerceInboxSignature | null;
  contentHash: string;
  termsHash: string;
  content: string;
  terms: string;
  title: string;
  createdAt: number;
  expiresAt: number;
  executedAt: number;
  cancelledAt: number;
  inboxUpdatedAt: string;
}>;

/** Public chain facts plus delivery bookkeeping. Never the documents. */
type InboxMetadata = Omit<
  CommerceInboxItem,
  "schemaVersion" | "content" | "terms" | "title"
>;

type InboxDocuments = Pick<CommerceInboxItem, "content" | "terms" | "title">;

/** Not authenticated, because deletion must work without a key. */
type InboxBookkeeping = Readonly<{
  /** Parties that gave up their copy. */
  releasedBy: readonly string[];
  /** Parties that stored this version themselves. Absent when not known. */
  syncedBy?: readonly string[];
}>;

type SealedInboxRecord = InboxMetadata &
  Readonly<{
    schemaVersion: typeof SEALED_SCHEMA_VERSION;
    sealed: SealedText;
  }> &
  InboxBookkeeping;

type LegacyInboxRecord = CommerceInboxItem &
  Partial<InboxBookkeeping>;

type StoredInboxRecord = SealedInboxRecord | LegacyInboxRecord;

type WalletIndex = Readonly<{
  schemaVersion: typeof SCHEMA_VERSION;
  addresses: readonly string[];
}>;

function enabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return (
    env.PPV_CLUSTER?.trim().toLowerCase() === "devnet" &&
    env.PPV_COMMERCE_INBOX_ENABLED?.trim().toLowerCase() === "true"
  );
}

export function isCommerceInboxEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return enabled(env);
}

function requireEnabled() {
  if (!enabled()) {
    throw new PpvCommerceInboxError(
      "COMMERCE_INBOX_DISABLED",
      404,
      "The PPV Commerce devnet inbox is disabled.",
    );
  }
}

function unavailable(code: string, message: string): never {
  throw new PpvCommerceInboxError(code, 503, message);
}

function requireKeyring(): InboxKeyring {
  try {
    return readInboxKeyring(process.env.PPV_INBOX_ENCRYPTION_KEYS);
  } catch {
    // Fail closed: without a usable key nothing is written, least of all plaintext.
    return unavailable(
      "COMMERCE_INBOX_ENCRYPTION_UNAVAILABLE",
      "The Commerce inbox is unavailable because encrypted storage is not configured.",
    );
  }
}

/** Only for the migration window. An unencrypted record is not authenticated. */
function legacyReadsAllowed() {
  return (
    process.env.PPV_COMMERCE_INBOX_READ_LEGACY?.trim().toLowerCase() === "true"
  );
}

function envelopeKey(agreementAddress: string) {
  return getPrivateStorageKey("ppv-commerce-inbox-envelope", agreementAddress);
}

function walletIndexKey(wallet: string) {
  return getPrivateStorageKey("ppv-commerce-inbox-index", wallet);
}

function walletLockKey(wallet: string) {
  return getPrivateStorageKey("ppv-commerce-inbox-lock", wallet);
}

function agreementLockKey(agreementAddress: string) {
  return getPrivateStorageKey(
    "ppv-commerce-inbox-agreement-lock",
    agreementAddress,
  );
}

function departureKey(wallet: string) {
  return getPrivateStorageKey("ppv-commerce-inbox-departed", wallet);
}

function userReference(userId: string) {
  return createHash("sha256").update(userId).digest("hex");
}

function signatureContext(signature: CommerceInboxSignature | null) {
  return signature
    ? [
        signature.signer,
        signature.versionSigned,
        signature.contentHashSigned,
        signature.termsHashSigned,
        signature.signedAt,
      ]
    : null;
}

/**
 * Bound to the ciphertext. Fixed order, because storage may reorder fields. It
 * covers the parties, so a changed record cannot hand the text to another wallet.
 */
function recordContext(record: InboxMetadata) {
  return JSON.stringify([
    "gwap:ppv-commerce-inbox",
    SEALED_SCHEMA_VERSION,
    record.agreementAddress,
    record.agreementIdHex,
    record.partyA,
    record.partyB,
    record.version,
    record.state,
    signatureContext(record.sigA),
    signatureContext(record.sigB),
    record.contentHash,
    record.termsHash,
    record.createdAt,
    record.expiresAt,
    record.executedAt,
    record.cancelledAt,
    record.inboxUpdatedAt,
  ]);
}

function metadataOf(record: InboxMetadata): InboxMetadata {
  return {
    agreementAddress: record.agreementAddress,
    agreementIdHex: record.agreementIdHex,
    partyA: record.partyA,
    partyB: record.partyB,
    version: record.version,
    state: record.state,
    sigA: record.sigA,
    sigB: record.sigB,
    contentHash: record.contentHash,
    termsHash: record.termsHash,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    executedAt: record.executedAt,
    cancelledAt: record.cancelledAt,
    inboxUpdatedAt: record.inboxUpdatedAt,
  };
}

function releasedParties(record: StoredInboxRecord | null) {
  return Array.isArray(record?.releasedBy)
    ? record.releasedBy.filter((value) => typeof value === "string")
    : [];
}

function sealRecord(
  keyring: InboxKeyring,
  metadata: InboxMetadata,
  documents: InboxDocuments,
  bookkeeping: InboxBookkeeping,
): SealedInboxRecord {
  return {
    schemaVersion: SEALED_SCHEMA_VERSION,
    ...metadata,
    sealed: sealText(
      keyring,
      JSON.stringify([documents.content, documents.terms, documents.title]),
      recordContext(metadata),
    ),
    ...bookkeeping,
  };
}

function openRecord(
  keyring: InboxKeyring,
  record: SealedInboxRecord,
): CommerceInboxItem {
  const metadata = metadataOf(record);
  const [content, terms, title] = JSON.parse(
    openText(keyring, record.sealed, recordContext(metadata)),
  ) as [string, string, string];
  return { schemaVersion: SCHEMA_VERSION, ...metadata, content, terms, title };
}

function isStoredRecord(value: unknown): value is StoredInboxRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<StoredInboxRecord>;
  return (
    (record.schemaVersion === SCHEMA_VERSION ||
      record.schemaVersion === SEALED_SCHEMA_VERSION) &&
    typeof record.agreementAddress === "string" &&
    typeof record.partyA === "string" &&
    typeof record.partyB === "string"
  );
}

async function readStoredRecord(agreementAddress: string) {
  const value = await getWorkspaceRedis().get<unknown>(
    envelopeKey(agreementAddress),
  );
  return isStoredRecord(value) && value.agreementAddress === agreementAddress
    ? value
    : null;
}

function parseJsonObject(value: string, label: string) {
  if (!value.trim() || value.length > MAX_DOCUMENT_CHARS) {
    throw new PpvCommerceInboxError(
      "INVALID_COMMERCE_DOCUMENT",
      400,
      `${label} must be between 1 and ${MAX_DOCUMENT_CHARS} characters.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new PpvCommerceInboxError(
      "INVALID_COMMERCE_DOCUMENT",
      400,
      `${label} must be valid JSON.`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PpvCommerceInboxError(
      "INVALID_COMMERCE_DOCUMENT",
      400,
      `${label} must be a JSON object.`,
    );
  }
  return parsed as Record<string, unknown>;
}

function titleFromContent(content: Record<string, unknown>) {
  const candidate = content.title;
  return typeof candidate === "string" && candidate.trim()
    ? candidate.trim().slice(0, 120)
    : "PPV Commerce agreement";
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Lock order is always agreement first, then wallet. */
async function withInboxLock<T>(lockKey: string, work: () => Promise<T>) {
  const redis = getWorkspaceRedis();
  const token = randomUUID();

  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    const acquired = await redis.setIfAbsent(lockKey, token, LOCK_TTL_SECONDS);
    if (acquired) {
      try {
        return await work();
      } finally {
        await redis.deleteIfValue(lockKey, token).catch(() => false);
      }
    }
    await sleep(LOCK_DELAY_MS);
  }

  throw new PpvCommerceInboxError(
    "COMMERCE_INBOX_BUSY",
    409,
    "The Commerce inbox is busy. Retry shortly.",
  );
}

async function readWalletIndex(wallet: string) {
  return readIndex(walletIndexKey(wallet));
}

async function readIndex(key: string) {
  const index = await getWorkspaceRedis().get<WalletIndex>(key);
  return index?.schemaVersion === SCHEMA_VERSION && Array.isArray(index.addresses)
    ? index.addresses.filter((value) => typeof value === "string")
    : [];
}

async function updateWalletIndex(
  wallet: string,
  change: (addresses: readonly string[]) => readonly string[],
) {
  await updateIndex(walletIndexKey(wallet), walletLockKey(wallet), change);
}

async function updateIndex(
  key: string,
  lockKey: string,
  change: (addresses: readonly string[]) => readonly string[],
) {
  await withInboxLock(lockKey, async () => {
    const redis = getWorkspaceRedis();
    const current = await readIndex(key);
    const next = change(current);
    if (next === current) return;
    if (next.length === 0) {
      await redis.del(key);
      return;
    }
    await redis.set<WalletIndex>(key, {
      schemaVersion: SCHEMA_VERSION,
      addresses: next,
    });
  });
}

async function addToWalletIndex(wallet: string, agreementAddress: string) {
  await updateWalletIndex(wallet, (addresses) => {
    const others = addresses.filter((value) => value !== agreementAddress);
    // Dropping the oldest entry would leave a document nobody can find or delete.
    if (others.length >= MAX_INDEXED_ITEMS) {
      throw new PpvCommerceInboxError(
        "COMMERCE_INBOX_FULL",
        409,
        "A Commerce inbox for this agreement is full.",
      );
    }
    return [agreementAddress, ...others];
  });
}

/** Makes a record findable again if the old 64-entry index had dropped it. */
async function restoreToWalletIndex(wallet: string, agreementAddress: string) {
  await updateWalletIndex(wallet, (addresses) =>
    addresses.includes(agreementAddress)
      ? addresses
      : [...addresses, agreementAddress],
  );
}

async function removeFromWalletIndex(
  wallet: string,
  removed: readonly string[],
) {
  const gone = new Set(removed);
  await updateWalletIndex(wallet, (addresses) =>
    addresses.some((value) => gone.has(value))
      ? addresses.filter((value) => !gone.has(value))
      : addresses,
  );
}

function sameHash(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

type DocumentVersion = Pick<
  InboxMetadata,
  "version" | "contentHash" | "termsHash"
>;

function sameVersion(left: DocumentVersion, right: DocumentVersion) {
  return (
    left.version === right.version &&
    sameHash(left.contentHash, right.contentHash) &&
    sameHash(left.termsHash, right.termsHash)
  );
}

/** True when `next` was read from the chain before `stored` was. */
function isOlder(next: InboxMetadata, stored: InboxMetadata) {
  return (
    next.version < stored.version ||
    (next.version === stored.version &&
      next.state === "pending" &&
      stored.state !== "pending")
  );
}

type FinalizedAgreement = Awaited<ReturnType<typeof readCommerceAgreement>>;

function metadataFromChain(
  agreement: FinalizedAgreement,
  inboxUpdatedAt: string,
): InboxMetadata {
  return metadataOf({
    ...agreement,
    agreementIdHex: agreement.agreementId,
    inboxUpdatedAt,
  });
}

/** Undefined when the chain says there is no such agreement; throws when it cannot say. */
async function readFinalized(record: InboxMetadata, authority: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new PpvCommerceInboxError("COMMERCE_CHAIN_TIMEOUT", 503)),
      CHAIN_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([
      readCommerceAgreement({
        authority,
        partyA: record.partyA,
        agreementIdHex: record.agreementIdHex,
      }),
      timeout,
    ]);
  } catch (error) {
    if (
      error instanceof PpvCommerceRequestError &&
      error.code === "AGREEMENT_NOT_FOUND"
    ) {
      return undefined;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The mark an account deletion leaves for each of its wallets: who and when.
 * Always written with `setIfAbsent`: direct Redis stores that value as it is,
 * and `deleteIfValue` only matches such a value there.
 */
async function readDeparture(wallet: string) {
  const value = await getWorkspaceRedis().get<unknown>(departureKey(wallet));
  const match =
    typeof value === "string" ? /^([0-9a-f]{64}):([0-9]+)$/.exec(value) : null;
  return match ? { value: match[0], user: match[1], at: Number(match[2]) } : null;
}

/**
 * False for a request of a deleted account: one that was under way, or one of a
 * session that outlived the account. A wallet that comes back later, usually
 * with a new account, is welcome again. Throws if the login provider cannot say.
 */
async function isStillHere(wallet: string, userId: string) {
  const departure = await readDeparture(wallet);
  if (!departure) return true;
  if (
    departure.user === userReference(userId) &&
    (Date.now() - departure.at < DEPARTURE_WINDOW_MS ||
      (await findWalletOwner(wallet)) !== userId)
  ) {
    return false;
  }
  await getWorkspaceRedis().deleteIfValue(departureKey(wallet), departure.value);
  return true;
}

/**
 * True only for a wallet with a mark that no account holds today. If the login
 * provider cannot say, the wallet counts as held: erasing cannot be undone.
 */
async function hasLeft(wallet: string) {
  if (!(await readDeparture(wallet))) return false;
  try {
    return (await findWalletOwner(wallet)) === null;
  } catch {
    return false;
  }
}

function accountDeleted(): never {
  throw new PpvCommerceInboxError(
    "COMMERCE_INBOX_ACCOUNT_DELETED",
    409,
    "This account is being deleted.",
  );
}

export async function syncCommerceInboxAgreement(input: {
  userId: string;
  authority: string;
  partyA: string;
  agreementIdHex: string;
  content: string;
  terms: string;
}) {
  requireEnabled();
  const keyring = requireKeyring();

  const [contentDocument, termsDocument] = [
    parseJsonObject(input.content, "Content"),
    parseJsonObject(input.terms, "Terms"),
  ];

  const agreement = await readCommerceAgreement({
    authority: input.authority,
    partyA: input.partyA,
    agreementIdHex: input.agreementIdHex,
  });

  const [contentHash, termsHash] = await Promise.all([
    hashDocumentHexV1(contentDocument),
    hashDocumentHexV1(termsDocument),
  ]);

  if (
    !sameHash(contentHash, agreement.contentHash) ||
    !sameHash(termsHash, agreement.termsHash)
  ) {
    throw new PpvCommerceInboxError(
      "COMMERCE_INBOX_DOCUMENT_MISMATCH",
      409,
      "The supplied documents do not match the finalized Commerce agreement.",
    );
  }

  const item: CommerceInboxItem = {
    schemaVersion: SCHEMA_VERSION,
    ...metadataFromChain(agreement, new Date().toISOString()),
    content: input.content,
    terms: input.terms,
    title: titleFromContent(contentDocument),
  };
  const parties = [item.partyA, item.partyB];

  if (!(await isStillHere(input.authority, input.userId))) accountDeleted();
  if (!(await readStoredRecord(item.agreementAddress))) {
    await countNewAgreement(
      item.agreementAddress,
      input.authority,
      parties.find((party) => party !== input.authority) ?? input.authority,
    );
  }

  await withInboxLock(agreementLockKey(item.agreementAddress), async () => {
    const stored = await readStoredRecord(item.agreementAddress);
    if (stored && isOlder(item, stored)) {
      throw new PpvCommerceInboxError(
        "COMMERCE_INBOX_STALE",
        409,
        "A newer state of this agreement is already stored. Reload and retry.",
      );
    }
    // A new version is a new proposal: earlier choices were about other text.
    const before = stored && sameVersion(stored, item) ? stored : null;
    // Whoever syncs wants a copy again; the other party's choice stands.
    const released = releasedParties(before).filter(
      (party) => party !== input.authority,
    );
    const writerUnknown =
      before !== null && !Array.isArray(before.syncedBy) && item.version > 1;
    const record = sealRecord(keyring, metadataOf(item), item, {
      releasedBy: released,
      ...(writerUnknown
        ? {}
        : {
            syncedBy: [
              ...new Set([...(before?.syncedBy ?? []), input.authority]),
            ],
          }),
    });

    // Looked at again; the login provider is too slow to be asked in here.
    if (await readDeparture(input.authority)) accountDeleted();

    // Index first: an interrupted write may leave an empty entry, never a
    // document that no wallet can find.
    await Promise.all([
      released.includes(item.partyA)
        ? undefined
        : addToWalletIndex(item.partyA, item.agreementAddress),
      released.includes(item.partyB)
        ? undefined
        : addToWalletIndex(item.partyB, item.agreementAddress),
    ]);
    await getWorkspaceRedis().set(envelopeKey(item.agreementAddress), record);
  });

  // An account deletion leaves its mark before it reads the list. So it finds
  // what was just written, or this finds the mark.
  if (await readDeparture(input.authority)) {
    await releaseCommerceInboxAgreement(input.authority, item.agreementAddress);
    accountDeleted();
  }

  return item;
}

/** Counts an agreement once, however often storing it is tried. */
async function countNewAgreement(
  agreementAddress: string,
  sender: string,
  recipient: string,
) {
  const redis = getWorkspaceRedis();
  const counted = getPrivateStorageKey(
    "ppv-commerce-inbox-counted",
    `${sender}:${agreementAddress}`,
  );
  if (await redis.get<unknown>(counted)) return;
  const rate = await checkDistributedRateLimit(
    `ppv-commerce-inbox-new:${sender}:${recipient}`,
    MAX_NEW_PER_SENDER_AND_DAY,
    DAY_MS,
  );
  if (!rate.allowed) {
    throw new PpvCommerceInboxError(
      "COMMERCE_INBOX_SENDER_LIMIT",
      429,
      "Too many new agreements for this party today.",
    );
  }
  await redis.set(counted, "counted", { ex: DAY_MS / 1_000 });
}

export type CommerceInboxListing = Readonly<{
  items: CommerceInboxItem[];
  /** Indexed for this wallet but not shown: wrong key, failed check, or not migrated. */
  unreadable: number;
  /** Older entries beyond the list limit. */
  notShown: number;
}>;

export async function listCommerceInbox(
  authority: string,
  userId: string,
): Promise<CommerceInboxListing> {
  requireEnabled();
  const keyring = requireKeyring();
  if (!(await isStillHere(authority, userId))) {
    return { items: [], unreadable: 0, notShown: 0 };
  }
  const indexed = await readWalletIndex(authority);
  const addresses = indexed.slice(0, MAX_LISTED_ITEMS);

  const items: CommerceInboxItem[] = [];
  let unreadable = 0;
  const reasons = new Set<string>();
  const failed = (reason: string) => {
    unreadable += 1;
    reasons.add(reason);
  };

  await Promise.all(
    addresses.map(async (address) => {
      let record: StoredInboxRecord | null;
      try {
        record = await readStoredRecord(address);
      } catch {
        failed("STORAGE_READ_FAILED");
        return;
      }
      if (!record) return;
      if (record.partyA !== authority && record.partyB !== authority) return;
      if (releasedParties(record).includes(authority)) return;

      if (record.schemaVersion === SCHEMA_VERSION) {
        if (!legacyReadsAllowed()) {
          failed("LEGACY_RECORD");
          return;
        }
        items.push({
          schemaVersion: SCHEMA_VERSION,
          ...metadataOf(record),
          content: record.content,
          terms: record.terms,
          title: record.title,
        });
        return;
      }
      try {
        items.push(openRecord(keyring, record));
      } catch (error) {
        failed(
          error instanceof InboxCryptoError ? error.code : "INTEGRITY_FAILURE",
        );
      }
    }),
  );

  if (unreadable > 0) {
    // Counts and fixed codes only: no address, wallet or text.
    console.error("ppv_commerce_inbox_unreadable", {
      count: unreadable,
      reasons: [...reasons].sort(),
    });
  }

  items.sort((left, right) =>
    right.inboxUpdatedAt.localeCompare(left.inboxUpdatedAt),
  );
  return { items, unreadable, notShown: indexed.length - addresses.length };
}

function otherParty(record: StoredInboxRecord | null, wallet: string) {
  if (record?.partyA === wallet) return record.partyB;
  if (record?.partyB === wallet) return record.partyA;
  return null;
}

/** From the stored record alone. The first version is always party A's. */
function wroteOrSigned(record: StoredInboxRecord, party: string) {
  const isPartyA = party === record.partyA;
  if (isPartyA ? record.sigA : record.sigB) return true;
  if (isPartyA && record.version === 1) return true;
  return Array.isArray(record.syncedBy)
    ? record.syncedBy.includes(party)
    : // An older record does not say who wrote a revision. Erasing is final.
      record.version > 1;
}

type ChainAccess = { down: boolean };

/** True, false, or null when it cannot be established. */
async function signedOnChain(
  record: StoredInboxRecord,
  party: string,
  chain: ChainAccess,
) {
  if (chain.down) return null;
  try {
    const agreement = await readFinalized(record, party);
    if (!agreement) return false;
    return (
      (party === agreement.partyA ? agreement.sigA : agreement.sigB) !== null
    );
  } catch {
    chain.down = true;
    return null;
  }
}

type ReleaseOutcome = "erased" | "released" | "absent";

/**
 * Ends one wallet's access to a text. The other party keeps its copy when it
 * wrote or signed this version. The stored signature can be behind the chain,
 * so without one the chain is asked; if it cannot answer, the copy is kept.
 * Nothing is kept for a party whose account was deleted.
 * The caller's own index entry is left to the caller.
 */
async function releaseCopy(
  wallet: string,
  agreementAddress: string,
  chain: ChainAccess,
): Promise<ReleaseOutcome> {
  // Asked before the lock is taken, so a slow chain cannot outlive the lock.
  const before = await readStoredRecord(agreementAddress);
  const otherBefore = otherParty(before, wallet);
  const otherLeft = otherBefore !== null && (await hasLeft(otherBefore));
  const signed =
    before &&
    otherBefore &&
    !otherLeft &&
    !releasedParties(before).includes(otherBefore) &&
    !wroteOrSigned(before, otherBefore)
      ? await signedOnChain(before, otherBefore, chain)
      : null;

  return withInboxLock(agreementLockKey(agreementAddress), async () => {
    const redis = getWorkspaceRedis();
    const record = await readStoredRecord(agreementAddress);
    const other = otherParty(record, wallet);
    if (!record || !other) return "absent";

    const unsigned =
      signed === false && before !== null && sameVersion(before, record);
    const otherKeeps =
      !releasedParties(record).includes(other) &&
      !otherLeft &&
      (wroteOrSigned(record, other) || !unsigned);
    if (otherKeeps) {
      await redis.set(envelopeKey(agreementAddress), {
        ...record,
        releasedBy: [...new Set([...releasedParties(record), wallet])],
      });
      return "released";
    }
    // The caller's own entry still leads here if this is interrupted.
    await removeFromWalletIndex(other, [agreementAddress]);
    await redis.del(envelopeKey(agreementAddress));
    return "erased";
  });
}

/**
 * Gives up one wallet's copy. Works while the inbox is switched off and without
 * an encryption key, so neither can block a deletion.
 */
export async function releaseCommerceInboxAgreement(
  wallet: string,
  agreementAddress: string,
): Promise<ReleaseOutcome> {
  const outcome = await releaseCopy(wallet, agreementAddress, { down: false });
  await withInboxLock(agreementLockKey(agreementAddress), async () => {
    // Last, so an interrupted deletion can be repeated. A sync in between wins.
    const record = await readStoredRecord(agreementAddress);
    if (otherParty(record, wallet) && !releasedParties(record).includes(wallet)) {
      return;
    }
    await removeFromWalletIndex(wallet, [agreementAddress]);
  });
  return outcome;
}

/** For a deletion that failed before the login provider was asked to delete. */
export async function keepCommerceInboxForWallets(
  userId: string,
  wallets: readonly string[],
) {
  for (const wallet of new Set(wallets)) {
    const departure = await readDeparture(wallet);
    if (departure?.user === userReference(userId)) {
      await getWorkspaceRedis().deleteIfValue(
        departureKey(wallet),
        departure.value,
      );
    }
  }
}

/** Hashed storage keys of a wallet's list, and when its account was deleted. */
type CleanupEntry = Readonly<{ index: string; lock: string; at: number }>;

async function updateCleanupQueue(
  change: (entries: readonly CleanupEntry[]) => readonly CleanupEntry[],
) {
  const scope = "ppv-commerce-inbox-cleanup";
  await withInboxLock(getPrivateStorageKey(`${scope}-lock`, "queue"), async () => {
    const next = change(await readCleanupQueue()).filter(
      (entry) => Date.now() - entry.at < CLEANUP_KEEP_MS,
    );
    const key = getPrivateStorageKey(scope, "queue");
    if (next.length === 0) await getWorkspaceRedis().del(key);
    else await getWorkspaceRedis().set(key, next, { ex: CLEANUP_KEEP_MS / 1_000 });
  });
}

async function readCleanupQueue(): Promise<readonly CleanupEntry[]> {
  const value = await getWorkspaceRedis().get<unknown>(
    getPrivateStorageKey("ppv-commerce-inbox-cleanup", "queue"),
  );
  return Array.isArray(value)
    ? value.filter(
        (entry) =>
          typeof entry?.index === "string" &&
          typeof entry.lock === "string" &&
          typeof entry.at === "number",
      )
    : [];
}

async function rememberForCleanup(wallet: string, at: number) {
  const index = walletIndexKey(wallet);
  await updateCleanupQueue((entries) => [
    ...entries.filter((entry) => entry.index !== index),
    { index, lock: walletLockKey(wallet), at },
  ]);
}

export type InboxCleanupReport = Readonly<
  Record<
    | "waiting"
    | "clean"
    | "held"
    | "affected"
    | "released"
    | "erased"
    | "failed"
    | "remaining",
    number
  >
>;

/**
 * Second look at deleted accounts, for a text that was stored after all: when
 * the login provider completed a deletion late, or a process died half way.
 * It only touches wallets that still carry the mark of a deletion and that no
 * account holds. Works without a key. Safe to stop, repeat and overlap.
 */
export async function cleanUpDeletedAccounts(
  options: Readonly<{
    apply: boolean;
    limit?: number;
    /** Told of each affected list. */
    onAffected?: (index: string) => void;
    /** Lists someone has confirmed; others are counted and left alone. */
    only?: ReadonlySet<string>;
  }>,
): Promise<InboxCleanupReport> {
  const totals = {
    waiting: 0,
    clean: 0,
    held: 0,
    affected: 0,
    released: 0,
    erased: 0,
    failed: 0,
    remaining: 0,
  };
  const queue = [...(await readCleanupQueue())].sort((a, b) => a.at - b.at);
  const ready = queue.filter((entry) => Date.now() - entry.at >= CLEANUP_WAIT_MS);
  totals.waiting = queue.length - ready.length;
  const batch = ready.slice(0, options.limit ?? CLEANUP_BATCH);
  totals.remaining = ready.length;

  const start = Date.now();
  for (const entry of batch) {
    if (Date.now() - start > CLEANUP_TIME_MS) break;
    totals.remaining -= 1;
    try {
      const apply =
        options.apply && (!options.only || options.only.has(entry.index));
      const outcome = await cleanUpWallet(entry, apply, totals);
      totals[outcome] += 1;
      if (outcome === "affected") options.onAffected?.(entry.index);
      if (
        options.apply &&
        outcome !== "affected" &&
        Date.now() - entry.at >= CLEANUP_DONE_MS
      ) {
        // By both: the wallet may have been deleted again in the meantime.
        await updateCleanupQueue((entries) =>
          entries.filter(
            (other) => other.index !== entry.index || other.at !== entry.at,
          ),
        );
      }
    } catch {
      totals.failed += 1;
    }
  }
  return totals;
}

/**
 * True for a text the wallet stored itself. What the other party stored since
 * the deletion stays for a wallet that returns. A record that does not say who
 * stored it is older than the deletion, so it counts as left over.
 */
function isLeftOver(record: StoredInboxRecord, party: string) {
  return (
    !releasedParties(record).includes(party) &&
    (!Array.isArray(record.syncedBy) || record.syncedBy.includes(party))
  );
}

/** The mark goes when a deletion fails early or the wallet is used again. */
async function isHeld(wallet: string) {
  return (
    !(await readDeparture(wallet)) || (await findWalletOwner(wallet)) !== null
  );
}

/** The agreement's lock keeps a sync from storing the text at this moment. */
async function dropEmptyEntry(entry: CleanupEntry, address: string) {
  await withInboxLock(agreementLockKey(address), async () => {
    if (await readStoredRecord(address)) return;
    await updateIndex(entry.index, entry.lock, (addresses) =>
      addresses.filter((value) => value !== address),
    );
  });
}

async function cleanUpWallet(
  entry: CleanupEntry,
  apply: boolean,
  totals: { released: number; erased: number },
): Promise<"clean" | "held" | "affected"> {
  let wallet: string | null = null;
  const left: string[] = [];
  for (const address of await readIndex(entry.index)) {
    const record = await readStoredRecord(address);
    if (!record && apply) await dropEmptyEntry(entry, address);
    const party =
      record &&
      [record.partyA, record.partyB].find(
        (value) => walletIndexKey(value) === entry.index,
      );
    if (!party) continue;
    if (!wallet && (await isHeld(party))) return "held";
    wallet = party;
    if (isLeftOver(record, party)) left.push(address);
  }
  if (!wallet || left.length === 0) return "clean";
  if (!apply) return "affected";
  for (const address of left) {
    // Asked again: someone may have signed up with this wallet just now.
    if (await isHeld(wallet)) return "held";
    const outcome = await releaseCommerceInboxAgreement(wallet, address);
    if (outcome !== "absent") totals[outcome] += 1;
  }
  return "affected";
}

/**
 * Account deletion. Throws rather than report success while an indexed text is
 * left. Texts no index lists are found by `endAbsentPartiesAccess`.
 */
export async function purgeCommerceInboxForWallets(
  userId: string,
  wallets: readonly string[],
) {
  const redis = getWorkspaceRedis();
  const own = [...new Set(wallets)];
  const totals = { erased: 0, released: 0, absent: 0 };
  const chain: ChainAccess = { down: false };
  // First, so that a sync still under way finds it when it has written.
  const at = Date.now();
  const departure = `${userReference(userId)}:${at}`;
  for (const wallet of own) {
    // Nothing to mark for someone who never used an inbox that is switched off.
    if (!enabled() && (await readWalletIndex(wallet)).length === 0) continue;
    await rememberForCleanup(wallet, at);
    await redis.del(departureKey(wallet));
    await redis.setIfAbsent(
      departureKey(wallet),
      departure,
      DEPARTURE_TTL_SECONDS,
    );
  }
  for (const wallet of own) {
    for (let pass = 0; ; pass += 1) {
      const addresses = await readWalletIndex(wallet);
      if (addresses.length === 0) break;
      if (pass === 3) throw new PpvCommerceInboxError("COMMERCE_INBOX_BUSY", 409);
      for (let start = 0; start < addresses.length; start += PURGE_BATCH) {
        const batch = addresses.slice(start, start + PURGE_BATCH);
        const outcomes = await Promise.all(
          batch.map((address) => releaseCopy(wallet, address, chain)),
        );
        for (const outcome of outcomes) totals[outcome] += 1;
        await removeFromWalletIndex(wallet, batch);
      }
    }
  }
  return totals;
}

export type InboxMigrationOutcome =
  | "current"
  | "reindex"
  | "encrypt"
  | "rotate"
  | "unverified"
  | "refused"
  | "missing";

async function readByStorageKey(storageKey: string) {
  const found = await getWorkspaceRedis().get<unknown>(storageKey);
  if (found === null) return "missing" as const;
  return isStoredRecord(found) &&
    envelopeKey(found.agreementAddress) === storageKey
    ? found
    : ("refused" as const);
}

/** Under the agreement's lock. */
async function eraseRecord(record: StoredInboxRecord) {
  await getWorkspaceRedis().del(envelopeKey(record.agreementAddress));
  for (const party of [record.partyA, record.partyB]) {
    await removeFromWalletIndex(party, [record.agreementAddress]);
  }
}

async function documentsMatchHashes(record: LegacyInboxRecord) {
  try {
    const [contentHash, termsHash] = await Promise.all([
      hashDocumentHexV1(parseJsonObject(record.content, "Content")),
      hashDocumentHexV1(parseJsonObject(record.terms, "Terms")),
    ]);
    return (
      sameHash(contentHash, record.contentHash) &&
      sameHash(termsHash, record.termsHash)
    );
  } catch {
    return false;
  }
}

/**
 * Brings one stored record to the active key and back into its parties'
 * indexes. An unencrypted record proves nothing about itself, so its facts are
 * taken from the chain; one the chain does not confirm is left alone until
 * someone decides about it. Safe to stop and repeat. `apply: false` reports.
 */
export async function migrateCommerceInboxRecord(
  storageKey: string,
  options: Readonly<{
    apply: boolean;
    acceptUnverified?: boolean;
    eraseUnverified?: boolean;
  }>,
): Promise<InboxMigrationOutcome> {
  const keyring = requireKeyring();
  const redis = getWorkspaceRedis();

  const found = await readByStorageKey(storageKey);
  if (typeof found === "string") return found;

  let confirmed: InboxMetadata | null = null;
  if (found.schemaVersion === SCHEMA_VERSION) {
    if (!(await documentsMatchHashes(found))) return "refused";
    const agreement = await readFinalized(found, found.partyA);
    if (
      agreement &&
      agreement.agreementAddress === found.agreementAddress &&
      agreement.partyB === found.partyB &&
      sameVersion(agreement, found)
    ) {
      confirmed = metadataFromChain(agreement, found.inboxUpdatedAt);
    }
  }

  return withInboxLock(agreementLockKey(found.agreementAddress), async () => {
    const record = await readStoredRecord(found.agreementAddress);
    if (!record) return "missing";
    if (
      record.schemaVersion !== found.schemaVersion ||
      !sameVersion(record, found)
    ) {
      throw new PpvCommerceInboxError("COMMERCE_INBOX_BUSY", 409);
    }

    let metadata: InboxMetadata = metadataOf(record);
    let documents: InboxDocuments;
    let outcome: InboxMigrationOutcome;
    if (record.schemaVersion === SEALED_SCHEMA_VERSION) {
      try {
        documents = openRecord(keyring, record);
      } catch {
        return "refused";
      }
      outcome =
        record.sealed.keyId === keyring.activeKeyId ? "current" : "rotate";
    } else {
      if (!confirmed && options.apply && options.eraseUnverified) {
        await eraseRecord(record);
        return "unverified";
      }
      if (!confirmed && !options.acceptUnverified) return "unverified";
      metadata = confirmed ?? metadata;
      documents = record;
      outcome = "encrypt";
    }

    const parties = [record.partyA, record.partyB];
    const released = releasedParties(record);
    const holders = parties.filter((party) => !released.includes(party));
    const indexes = await Promise.all(holders.map(readWalletIndex));
    if (
      outcome === "current" &&
      indexes.some((addresses) => !addresses.includes(record.agreementAddress))
    ) {
      outcome = "reindex";
    }

    if (!options.apply) return outcome;

    for (const party of holders) {
      await restoreToWalletIndex(party, record.agreementAddress);
    }
    if (
      record.schemaVersion === SEALED_SCHEMA_VERSION &&
      record.sealed.keyId === keyring.activeKeyId
    ) {
      return outcome;
    }
    const next = sealRecord(keyring, metadata, documents, {
      releasedBy: released,
      ...(Array.isArray(record.syncedBy) ? { syncedBy: record.syncedBy } : {}),
    });
    openRecord(keyring, next);
    await redis.set(storageKey, next);
    return outcome;
  });
}

/**
 * When an agreement ended, in ms, or null while it may still matter. Only what
 * the finalized chain proves counts: cancelled, or never fully signed in time.
 * Both are final. The chain has no completion of a signed agreement, so a
 * signed one never ends here.
 */
function endedAt(agreement: FinalizedAgreement) {
  if (agreement.state === "cancelled" && agreement.cancelledAt > 0) {
    return agreement.cancelledAt * 1_000;
  }
  const lapsed = agreement.expiresAt * 1_000;
  return agreement.state === "pending" && lapsed > 0 && lapsed <= Date.now()
    ? lapsed
    : null;
}

/**
 * Retention: erases a text for both parties when its agreement ended more than
 * `days` ago. Nothing expires by itself, so a mistake or an outage keeps a text.
 */
export async function eraseEndedCommerceInboxRecord(
  storageKey: string,
  options: Readonly<{ apply: boolean; days: number }>,
): Promise<
  "active" | "waiting" | "due" | "erased" | "unverified" | "refused" | "missing"
> {
  if (!Number.isInteger(options.days) || options.days < 1) {
    throw new RangeError("days must be a whole number of at least 1");
  }
  const found = await readByStorageKey(storageKey);
  if (typeof found === "string") return found;
  const agreement = await readFinalized(found, found.partyA);
  if (!agreement || agreement.agreementAddress !== found.agreementAddress) {
    return "unverified";
  }
  const ended = endedAt(agreement);
  if (ended === null) return "active";
  if (Date.now() - ended < options.days * DAY_MS) return "waiting";
  if (!options.apply) return "due";
  return withInboxLock(agreementLockKey(found.agreementAddress), async () => {
    const record = await readStoredRecord(found.agreementAddress);
    if (!record) return "missing";
    await eraseRecord(record);
    return "erased";
  });
}

/**
 * Repeats account deletions the inbox did not see: by a build that did not
 * clean it, or undone by a restored backup. For each party that wrote, stored
 * or signed the text and has no account, access ends by the usual rule. A party
 * that did none of that may simply not have joined yet; it is left alone and
 * keeps no text alive. A wrong `hasAccount` erases texts people still use, so
 * the caller must make sure it asks the right login provider.
 */
export async function endAbsentPartiesAccess(
  storageKey: string,
  hasAccount: (wallet: string) => Promise<boolean>,
  options: Readonly<{ apply: boolean }>,
): Promise<"kept" | "affected" | "released" | "erased" | "refused" | "missing"> {
  const found = await readByStorageKey(storageKey);
  if (typeof found === "string") return found;
  const absent: string[] = [];
  for (const party of [found.partyA, found.partyB]) {
    if (
      !releasedParties(found).includes(party) &&
      wroteOrSigned(found, party) &&
      !(await hasAccount(party))
    ) {
      absent.push(party);
    }
  }
  if (absent.length === 0) return "kept";
  if (!options.apply) return "affected";
  let result: "released" | "erased" = "released";
  for (const party of absent) {
    const outcome = await releaseCommerceInboxAgreement(
      party,
      found.agreementAddress,
    );
    if (outcome === "erased") result = "erased";
  }
  return result;
}

export function pendingIncomingCommerceCount(
  authority: string,
  items: readonly CommerceInboxItem[],
) {
  return items.filter(
    (item) =>
      item.partyB === authority &&
      item.state === "pending" &&
      item.sigB === null,
  ).length;
}
