import { world } from "./inbox-world.mjs";

export async function getAuthenticatedWalletIdentityResult(request) {
  const token = request?.headers.get("authorization")?.replace(/^Bearer /, "");
  const identity = world.identities.get(token);
  return identity ? { status: "ready", identity } : { status: "unauthenticated" };
}
export async function getAuthenticatedWalletIdentity(request) {
  const result = await getAuthenticatedWalletIdentityResult(request);
  return result.status === "ready" ? result.identity : null;
}
export const getPrivyServerClient = () => ({
  users: () => ({
    async delete(userId) {
      if (world.deleteUserFails) throw new Error("login provider unavailable");
      await world.beforeDeleteUser?.();
      // The answer is lost; the deletion happens when the test says so, or never.
      if (world.deleteUserLate) {
        world.deleteUserLate(() => world.deletedUsers.push(userId));
        throw new Error("login provider timed out");
      }
      world.deletedUsers.push(userId);
      world.afterDeleteUser?.();
    },
  }),
});
export async function clearWalletIdentityCache() {}

export async function hasLoginAccount(userId) {
  if (world.privyDown) throw new Error("login provider unavailable");
  return !world.deletedUsers.includes(userId);
}

/** Like Privy, this knows wallets the cached identity does not list. */
const linked = (identity) =>
  world.deletedUsers.includes(identity.userId)
    ? []
    : [identity.verifiedWallet, identity.embeddedWallet, ...(identity.more ?? [])].filter(Boolean);

export async function getLinkedSolanaWallets(userId) {
  if (world.privyDown) throw new Error("login provider unavailable");
  if (world.deletedUsers.includes(userId)) throw new Error("no such user");
  return [...world.identities.values()].filter((i) => i.userId === userId).flatMap(linked);
}
export async function findWalletOwner(address) {
  await world.ownerPause?.();
  if (world.privyDown) throw new Error("login provider unavailable");
  const owner = [...world.identities.values()].find((i) => linked(i).includes(address));
  return owner?.userId ?? null;
}
