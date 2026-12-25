/** Shared state of the inbox test doubles. Synthetic data only. */
export const world = (globalThis.__ppvInboxWorld ??= {
  /** storage key -> { json, expiresAt } */
  store: new Map(),
  /** (operation, key) => void | Promise; throw to simulate a storage failure */
  fault: null,
  /** bearer token -> WalletIdentity */
  identities: new Map(),
  deletedUsers: [],
  /** agreement id -> finalized agreement */
  chain: new Map(),
  chainDown: false,
  /** () => Promise; runs after a chain read, before its answer arrives */
  chainPause: null,
  privyDown: false,
  /** () => Promise; before the login provider names a wallet's owner */
  ownerPause: null,
  deleteUserFails: false,
  /** (complete) => void; the deletion reports an error and may complete later */
  deleteUserLate: null,
  beforeDeleteUser: null,
  afterDeleteUser: null,
});
