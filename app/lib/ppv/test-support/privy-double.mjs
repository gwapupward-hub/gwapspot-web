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
      world.deletedUsers.push(userId);
    },
  }),
});
export async function clearWalletIdentityCache() {}

/** Like Privy, this knows wallets the cached identity does not list. */
const linked = (identity) =>
  world.deletedUsers.includes(identity.userId)
    ? []
    : [identity.verifiedWallet, identity.embeddedWallet, ...(identity.more ?? [])].filter(Boolean);

export async function getLinkedSolanaWallets(userId) {
  if (world.privyDown) throw new Error("login provider unavailable");
  return [...world.identities.values()].filter((i) => i.userId === userId).flatMap(linked);
}
export async function findWalletOwner(address) {
  if (world.privyDown) throw new Error("login provider unavailable");
  const owner = [...world.identities.values()].find((i) => linked(i).includes(address));
  return owner?.userId ?? null;
}
