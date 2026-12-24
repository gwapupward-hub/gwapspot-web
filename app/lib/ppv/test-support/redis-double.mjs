import { createHash } from "node:crypto";
import { world } from "./inbox-world.mjs";

// JSONB does not keep field order, so neither does this store.
const reorder = (value) =>
  Array.isArray(value)
    ? value.map(reorder)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)]),
        )
      : value;

const live = (key) => {
  const entry = world.store.get(key);
  if (entry && entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    world.store.delete(key);
    return null;
  }
  return entry ?? null;
};
const step = async (operation, key) => {
  await new Promise((resolve) => setImmediate(resolve));
  await world.fault?.(operation, key);
};
const put = (key, value, seconds) =>
  world.store.set(key, {
    json: JSON.stringify(value),
    expiresAt: seconds ? Date.now() + seconds * 1_000 : null,
  });

const redis = {
  async get(key) {
    await step("get", key);
    const entry = live(key);
    return entry ? reorder(JSON.parse(entry.json)) : null;
  },
  async set(key, value, options) {
    await step("set", key);
    put(key, value, options?.ex);
  },
  async setIfAbsent(key, value, seconds) {
    await step("setIfAbsent", key);
    if (live(key)) return false;
    put(key, value, seconds);
    return true;
  },
  async setIfAbsentValue(key, value) {
    await step("setIfAbsentValue", key);
    if (live(key)) return false;
    put(key, value);
    return true;
  },
  async deleteIfValue(key, value) {
    await step("deleteIfValue", key);
    if (live(key)?.json !== JSON.stringify(value)) return false;
    return world.store.delete(key);
  },
  async del(key) {
    await step("del", key);
    return world.store.delete(key) ? 1 : 0;
  },
  async incr(key) {
    await step("incr", key);
    const next = Number(JSON.parse(live(key)?.json ?? "0")) + 1;
    put(key, next);
    return next;
  },
  async expire() {
    return 1;
  },
  async ping() {
    return true;
  },
};

export const getWorkspaceRedis = () => redis;

export function getPrivateStorageKey(scope, subject) {
  const digest = createHash("sha256").update(subject).digest("hex");
  return `gwap:sprint5:v1:${scope}:${digest}`;
}

export async function checkDistributedRateLimit(subject, limit) {
  const count = await redis.incr(getPrivateStorageKey("rate", subject));
  return { allowed: count <= limit, retryAfter: count <= limit ? 0 : 1 };
}
