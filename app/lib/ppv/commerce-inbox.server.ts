import "server-only";

import { randomUUID } from "node:crypto";
import { getPrivateStorageKey, getWorkspaceRedis } from "../redis";
import { hashDocumentHexV1 } from "../ppv-sdk/canonical";
import { readCommerceAgreement } from "./commerce.server";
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

type SealedInboxRecord = InboxMetadata &
  Readonly<{
    schemaVersion: typeof SEALED_SCHEMA_VERSION;
    sealed: SealedText;
    /** Parties that gave up their copy. Not authenticated: deletion must work without a key. */
    releasedBy: readonly string[];
  }>;

type LegacyInboxRecord = CommerceInboxItem &
  Readonly<{ releasedBy?: readonly string[] }>;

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

/** Unset means no automatic expiry: the period is an open legal decision. */
function retentionSeconds() {
  const value = process.env.PPV_COMMERCE_INBOX_RETENTION_DAYS?.trim();
  if (!value) return null;
  const days = /^[0-9]{1,4}$/.test(value) ? Number(value) : 0;
  if (days < 1 || days > 3_650) {
    return unavailable(
      "COMMERCE_INBOX_RETENTION_INVALID",
      "The Commerce inbox is unavailable because its retention period is not valid.",
    );
  }
  return days * 86_400;
}

function expiryFor(inboxUpdatedAt: string) {
  const retention = retentionSeconds();
  if (retention === null) return undefined;
  const age = Math.floor((Date.now() - Date.parse(inboxUpdatedAt)) / 1_000);
  return { ex: Math.max(1, retention - (Number.isFinite(age) ? age : 0)) };
}

/** A wrong retention setting must not block a deletion. */
function expiryForRelease(inboxUpdatedAt: string) {
  try {
    return expiryFor(inboxUpdatedAt);
  } catch {
    return undefined;
  }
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
  releasedBy: readonly string[],
): SealedInboxRecord {
  return {
    schemaVersion: SEALED_SCHEMA_VERSION,
    ...metadata,
    sealed: sealText(
      keyring,
      JSON.stringify([documents.content, documents.terms, documents.title]),
      recordContext(metadata),
    ),
    releasedBy,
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
  const index = await getWorkspaceRedis().get<WalletIndex>(
    walletIndexKey(wallet),
  );
  return index?.schemaVersion === SCHEMA_VERSION && Array.isArray(index.addresses)
    ? index.addresses.filter((value) => typeof value === "string")
    : [];
}

async function updateWalletIndex(
  wallet: string,
  change: (addresses: readonly string[]) => readonly string[],
) {
  await withInboxLock(walletLockKey(wallet), async () => {
    const redis = getWorkspaceRedis();
    const next = change(await readWalletIndex(wallet));
    if (next.length === 0) {
      await redis.del(walletIndexKey(wallet));
      return;
    }
    await redis.set<WalletIndex>(walletIndexKey(wallet), {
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

async function removeFromWalletIndex(wallet: string, agreementAddress: string) {
  await updateWalletIndex(wallet, (addresses) =>
    addresses.filter((value) => value !== agreementAddress),
  );
}

function sameHash(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export async function syncCommerceInboxAgreement(input: {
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
    agreementAddress: agreement.agreementAddress,
    agreementIdHex: agreement.agreementId,
    partyA: agreement.partyA,
    partyB: agreement.partyB,
    version: agreement.version,
    state: agreement.state,
    sigA: agreement.sigA,
    sigB: agreement.sigB,
    contentHash: agreement.contentHash,
    termsHash: agreement.termsHash,
    content: input.content,
    terms: input.terms,
    title: titleFromContent(contentDocument),
    createdAt: agreement.createdAt,
    expiresAt: agreement.expiresAt,
    executedAt: agreement.executedAt,
    cancelledAt: agreement.cancelledAt,
    inboxUpdatedAt: new Date().toISOString(),
  };

  await withInboxLock(agreementLockKey(item.agreementAddress), async () => {
    // Whoever syncs wants a copy again; the other party's choice stands.
    const released = releasedParties(
      await readStoredRecord(item.agreementAddress),
    ).filter((party) => party !== input.authority);
    const record = sealRecord(keyring, metadataOf(item), item, released);
    const expiry = expiryFor(item.inboxUpdatedAt);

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
    await getWorkspaceRedis().set(
      envelopeKey(item.agreementAddress),
      record,
      expiry,
    );
  });

  return item;
}

export type CommerceInboxListing = Readonly<{
  items: CommerceInboxItem[];
  /** Indexed for this wallet but not shown: wrong key, failed check, or not migrated. */
  unreadable: number;
}>;

export async function listCommerceInbox(
  authority: string,
): Promise<CommerceInboxListing> {
  requireEnabled();
  const keyring = requireKeyring();
  const addresses = (await readWalletIndex(authority)).slice(0, MAX_LISTED_ITEMS);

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
  return { items, unreadable };
}

/**
 * The other party keeps its copy when it wrote the agreement or signed it. The
 * stored signature can be behind the chain, so an unsigned copy is checked
 * there. If that is impossible the copy is kept: erasing cannot be undone.
 */
async function otherPartyKeepsCopy(record: StoredInboxRecord, wallet: string) {
  const other = wallet === record.partyA ? record.partyB : record.partyA;
  if (releasedParties(record).includes(other)) return false;
  if (other === record.partyA || record.sigB) return true;
  try {
    const agreement = await readCommerceAgreement({
      authority: other,
      partyA: record.partyA,
      agreementIdHex: record.agreementIdHex,
    });
    return agreement.sigB !== null;
  } catch {
    return true;
  }
}

/**
 * Gives up one wallet's copy. Works while the inbox is switched off and without
 * an encryption key, so neither can block a deletion.
 */
export async function releaseCommerceInboxAgreement(
  wallet: string,
  agreementAddress: string,
): Promise<"erased" | "released" | "absent"> {
  return withInboxLock(agreementLockKey(agreementAddress), async () => {
    const redis = getWorkspaceRedis();
    const record = await readStoredRecord(agreementAddress);
    const isParty =
      record !== null && (record.partyA === wallet || record.partyB === wallet);
    let outcome: "erased" | "released" | "absent" = "absent";

    if (isParty && (await otherPartyKeepsCopy(record, wallet))) {
      await redis.set(
        envelopeKey(agreementAddress),
        {
          ...record,
          releasedBy: [...new Set([...releasedParties(record), wallet])],
        },
        expiryForRelease(record.inboxUpdatedAt),
      );
      outcome = "released";
    } else if (isParty) {
      await redis.del(envelopeKey(agreementAddress));
      await removeFromWalletIndex(
        wallet === record.partyA ? record.partyB : record.partyA,
        agreementAddress,
      );
      outcome = "erased";
    }
    // Last, so an interrupted deletion can be repeated.
    await removeFromWalletIndex(wallet, agreementAddress);
    return outcome;
  });
}

/** Account deletion. Throws rather than report success while anything is left. */
export async function purgeCommerceInboxForWallets(wallets: readonly string[]) {
  const totals = { erased: 0, released: 0, absent: 0 };
  for (const wallet of new Set(wallets)) {
    for (const address of await readWalletIndex(wallet)) {
      totals[await releaseCommerceInboxAgreement(wallet, address)] += 1;
    }
    if ((await readWalletIndex(wallet)).length > 0) {
      throw new PpvCommerceInboxError("COMMERCE_INBOX_BUSY", 409);
    }
  }
  return totals;
}

export type InboxMigrationOutcome =
  | "current"
  | "encrypt"
  | "rotate"
  | "refused"
  | "missing";

/**
 * Brings one stored record to the active key: encrypts a legacy record or
 * re-encrypts one under an older key. Safe to stop and repeat. `apply: false`
 * reports what would happen.
 */
export async function migrateCommerceInboxRecord(
  storageKey: string,
  options: Readonly<{ apply: boolean }>,
): Promise<InboxMigrationOutcome> {
  const keyring = requireKeyring();
  const redis = getWorkspaceRedis();
  const found = await redis.get<unknown>(storageKey);
  if (found === null) return "missing";
  if (
    !isStoredRecord(found) ||
    envelopeKey(found.agreementAddress) !== storageKey
  ) {
    return "refused";
  }

  return withInboxLock(agreementLockKey(found.agreementAddress), async () => {
    const record = await readStoredRecord(found.agreementAddress);
    if (!record) return "missing";

    let documents: InboxDocuments;
    let outcome: InboxMigrationOutcome;
    if (record.schemaVersion === SEALED_SCHEMA_VERSION) {
      try {
        documents = openRecord(keyring, record);
      } catch {
        return "refused";
      }
      if (record.sealed.keyId === keyring.activeKeyId) return "current";
      outcome = "rotate";
    } else {
      // Only text that still matches the hashes both parties saw is carried over.
      try {
        const [contentHash, termsHash] = await Promise.all([
          hashDocumentHexV1(parseJsonObject(record.content, "Content")),
          hashDocumentHexV1(parseJsonObject(record.terms, "Terms")),
        ]);
        if (
          !sameHash(contentHash, record.contentHash) ||
          !sameHash(termsHash, record.termsHash)
        ) {
          return "refused";
        }
      } catch {
        return "refused";
      }
      documents = record;
      outcome = "encrypt";
    }

    if (options.apply) {
      const metadata = metadataOf(record);
      const next = sealRecord(
        keyring,
        metadata,
        documents,
        releasedParties(record),
      );
      openRecord(keyring, next);
      for (const party of [record.partyA, record.partyB]) {
        if (!next.releasedBy.includes(party)) {
          await restoreToWalletIndex(party, record.agreementAddress);
        }
      }
      await redis.set(storageKey, next, expiryFor(record.inboxUpdatedAt));
    }
    return outcome;
  });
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
