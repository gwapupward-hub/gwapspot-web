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
  deleteUserFails: false,
  beforeDeleteUser: null,
  afterDeleteUser: null,
});
