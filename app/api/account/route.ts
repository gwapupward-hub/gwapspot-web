import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { deleteDeveloperApiAccount } from "../../app/lib/developer-api";
import { deleteDeveloperBillingAccount } from "../../app/lib/developer-billing";
import { clearAccountWorkspace } from "../../app/lib/os-server";
import { resolveGnsIdentity } from "../../app/lib/gns";
import {
  deleteAccountInRecoverableOrder,
  deleteOrConfirmGone,
} from "../../lib/account-deletion-core";
import { isWalletAuthConfigured } from "../../lib/auth-config";
import { deleteDailyIdeasDataForGwapAccount } from "../../lib/daily-ideas-account-cleanup";
import { resolveDailyIdeasGwapAccount } from "../../lib/daily-ideas-gwap-account";
import { deleteGwapAccount } from "../../lib/gwap-account";
import { clearGnsRegistrationSync } from "../../lib/gns-registration-sync";
import { getPrivateStorageKey, getWorkspaceRedis } from "../../lib/redis";
import {
  keepCommerceInboxForWallets,
  purgeCommerceInboxForWallets,
} from "../../lib/ppv/commerce-inbox.server";
import {
  clearWalletIdentityCache,
  findWalletOwner,
  getAuthenticatedWalletIdentity,
  getLinkedSolanaWallets,
  getPrivyServerClient,
  hasLoginAccount,
} from "../../lib/privy-server";
import {
  auditAuthEvent,
  checkRateLimit,
  hasValidOrigin,
} from "../../lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A full PPV Commerce inbox takes several seconds to clear.
export const maxDuration = 60;

// Longer than one deletion can run.
const DELETION_LOCK_SECONDS = 120;

/**
 * All wallets linked now, plus earlier ones nobody holds. A wallet that has
 * moved to another account belongs to that account, and so do its agreements.
 */
async function walletsToClear(userId: string, known: readonly string[]) {
  const linked = await getLinkedSolanaWallets(userId);
  const earlier = known.filter((address) => !linked.includes(address));
  const owners = await Promise.all(earlier.map(findWalletOwner));
  return [
    ...linked,
    ...earlier.filter((_, position) => owners[position] === null),
  ];
}

export async function GET(request: Request) {
  if (!isWalletAuthConfigured()) {
    return NextResponse.json(
      { error: "Authentication is not configured" },
      { status: 503 },
    );
  }

  const identity = await getAuthenticatedWalletIdentity(request);
  if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const gns = await resolveGnsIdentity(identity.verifiedWallet).catch(() => null);
    const account = await resolveDailyIdeasGwapAccount(identity, {
      primaryGnsIdentity: gns?.status === "found" ? gns.name : null,
    });

    return NextResponse.json(
      {
        id: account.id,
        linkedAccounts: {
          privy: true,
          telegram: account.telegramUserId
            ? { userId: account.telegramUserId }
            : null,
        },
        wallets: account.wallets.map((wallet) => ({
          address: wallet.address,
          kind: wallet.kind,
          primary: wallet.address === account.primaryWallet,
        })),
        primaryWallet: account.primaryWallet,
        primaryGnsIdentity: account.primaryGnsIdentity,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "GWAP account is temporarily unavailable" },
      { status: 503 },
    );
  }
}

export async function DELETE(request: Request) {
  if (!isWalletAuthConfigured()) {
    return NextResponse.json(
      { error: "Authentication is not configured" },
      { status: 503 },
    );
  }

  const identity = await getAuthenticatedWalletIdentity(request);
  if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasValidOrigin(request)) {
    auditAuthEvent("account.delete", identity.userId, "rejected");
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const rate = await checkRateLimit(
    `account-delete:${identity.userId}`,
    3,
    60 * 60_000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many deletion attempts" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const redis = getWorkspaceRedis();
  const lockKey = getPrivateStorageKey("account-delete-lock", identity.userId);
  const lockToken = randomUUID();
  let locked = false;
  let identityDeletionStarted = false;
  let inboxWallets: readonly string[] = [];
  try {
    const body = (await request.json()) as { confirmation?: unknown };
    if (body.confirmation !== "DELETE") {
      auditAuthEvent("account.delete", identity.userId, "rejected");
      return NextResponse.json({ error: "Confirmation is required" }, { status: 400 });
    }

    // Two deletions at once could undo each other's work.
    if (!(await redis.setIfAbsent(lockKey, lockToken, DELETION_LOCK_SECONDS))) {
      return NextResponse.json(
        { error: "This account is already being deleted." },
        { status: 409 },
      );
    }
    locked = true;

    // Reconcile any legacy Privy-keyed Daily Ideas state into the canonical
    // GWAP account before deletion so no historical account data is orphaned.
    const gwapAccount = await resolveDailyIdeasGwapAccount(identity);
    inboxWallets = await walletsToClear(
      identity.userId,
      gwapAccount.wallets.map((wallet) => wallet.address),
    );
    await deleteAccountInRecoverableOrder({
      purgeApplicationData: async () => {
        // Billing cleanup runs first because an active Stripe subscription must
        // block deletion before any other account data is changed.
        await deleteDeveloperBillingAccount(identity.userId);
        await purgeCommerceInboxForWallets(identity.userId, inboxWallets);
        await Promise.all([
          deleteDeveloperApiAccount(identity.userId),
          clearAccountWorkspace(gwapAccount.id),
          deleteDailyIdeasDataForGwapAccount(gwapAccount.id),
          clearGnsRegistrationSync(gwapAccount.id),
          clearWalletIdentityCache(identity.userId),
        ]);
        await deleteGwapAccount(gwapAccount.id);
      },
      deleteIdentity: () => {
        identityDeletionStarted = true;
        return deleteOrConfirmGone({
          remove: () => getPrivyServerClient().users().delete(identity.userId),
          exists: () => hasLoginAccount(identity.userId),
        });
      },
    });
    auditAuthEvent("account.delete", identity.userId, "success");
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (locked) {
      // Once asked, the login provider may still complete the deletion. The
      // inbox then stays closed for ten minutes and opens again by itself.
      if (!identityDeletionStarted) {
        await keepCommerceInboxForWallets(identity.userId, inboxWallets).catch(
          () => {},
        );
      }
      await redis.deleteIfValue(lockKey, lockToken).catch(() => false);
    }
    auditAuthEvent("account.delete", identity.userId, "failed");
    if (
      error instanceof Error &&
      error.message === "ACTIVE_DEVELOPER_SUBSCRIPTION"
    ) {
      return NextResponse.json(
        {
          error:
            "Cancel the active developer subscription before deleting this account.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Account deletion failed" }, { status: 500 });
  }
}
