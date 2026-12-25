import { world } from "./inbox-world.mjs";

export class PpvCommerceRequestError extends Error {
  constructor(code, status = 400, message = code) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Same party rule as readCommerceAgreement in commerce.server.ts. */
export async function readCommerceAgreement({ authority, partyA, agreementIdHex }) {
  const agreement = world.chain.get(agreementIdHex);
  await world.chainPause?.();
  if (world.chainDown) throw new Error("chain unavailable");
  if (!agreement || agreement.partyA !== partyA) {
    throw new PpvCommerceRequestError("AGREEMENT_NOT_FOUND", 404);
  }
  if (authority !== agreement.partyA && authority !== agreement.partyB) {
    throw new PpvCommerceRequestError("NOT_A_PARTY", 403);
  }
  return agreement;
}
