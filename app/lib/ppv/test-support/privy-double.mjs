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
      world.deletedUsers.push(userId);
    },
  }),
});
export async function clearWalletIdentityCache() {}
