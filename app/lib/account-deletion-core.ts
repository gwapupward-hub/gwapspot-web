export type AccountDeletionSteps = {
  deleteIdentity: () => Promise<void>;
  purgeApplicationData: () => Promise<void>;
};

export async function deleteAccountInRecoverableOrder(
  steps: AccountDeletionSteps,
) {
  // Keep the identity valid until every application-owned record has been
  // purged so a transient storage failure can be retried by the same user.
  await steps.purgeApplicationData();
  await steps.deleteIdentity();
}

/**
 * The answer to a deletion can get lost on the way. Success is what counts:
 * the account is gone. Throws the original error while it exists or if unknown.
 */
export async function deleteOrConfirmGone(steps: {
  remove: () => Promise<unknown>;
  exists: () => Promise<boolean>;
}) {
  try {
    await steps.remove();
  } catch (error) {
    if (await steps.exists().catch(() => true)) throw error;
  }
}
