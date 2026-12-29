import { SCHEMA_VERSION, STATUSES, toMillis } from '../Credits/aiCreditsSchema';
import { auth } from './firebaseClient';

const url = process.env.REACT_APP_CREDITS_FEED_URL ?? 'https://172-232-135-212.sslip.io/credits.json';
export const FEED_URL = url === 'off' ? '' : url;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasText = (v) => typeof v === 'string' && v.trim() !== '';
const isTimestamp = (v) => hasText(v) && toMillis(v) !== null;

export const fetchCreditsFeed = async () => {
  if (!FEED_URL) return null;

  const user = auth.currentUser;
  const token = await user?.getIdToken();
  if (!hasText(token) || auth.currentUser !== user) {
    throw new Error('Credits feed requires a signed-in user');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(FEED_URL, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Credits feed returned ${response.status}`);
    const feed = await response.json();
    if (!Array.isArray(feed)) throw new Error('Expected an array from the credits feed');
    return feed.filter(isObject);
  } finally {
    clearTimeout(timer);
  }
};

const overlayAccount = (account, entry) => {
  const usage = { ...account.usage };
  for (const key of ['remaining', 'limit', 'used']) {
    if (!Number.isFinite(entry[key])) continue;
    if (key !== 'used' && entry[key] !== usage[key]) {
      // Let normalizeCredits derive the percentage from the new quota.
      delete usage.usedPercent;
      delete usage.display;
    }
    usage[key] = entry[key];
  }
  if (hasText(entry.unit)) usage.unit = entry.unit;

  const result = { ...account, usage };
  if (!hasText(account.plan) && hasText(entry.plan)) result.plan = entry.plan;
  if (STATUSES.includes(entry.status)) result.status = entry.status;
  if (isTimestamp(entry.expires_at)) result.expiresAt = entry.expires_at;
  if (isTimestamp(entry.resets_at)) {
    result.reset = { ...account.reset, nextResetAt: entry.resets_at };
  }
  return result;
};

/** Apply the latest qq2 readings without changing the Firestore snapshot. */
export const overlayFeed = (doc, feed) => {
  const accounts = Array.isArray(doc?.accounts) ? [...doc.accounts] : [];
  let feedUpdatedAt = null;
  for (const entry of Array.isArray(feed) ? feed : []) {
    if (!isObject(entry)) continue;
    const id = hasText(entry.id) ? entry.id : null;
    const index = id ? accounts.findIndex((account) => account?.id === id) : -1;
    if (index >= 0) {
      accounts[index] = overlayAccount(accounts[index], entry);
    } else {
      if (!hasText(entry.provider)) continue;
      const category = hasText(entry.category) ? entry.category : 'promo';
      accounts.push(overlayAccount({ id, provider: entry.provider, category }, entry));
    }

    const updated = entry.updated_at;
    if (isTimestamp(updated) && (!feedUpdatedAt || toMillis(updated) > toMillis(feedUpdatedAt))) {
      feedUpdatedAt = updated;
    }
  }

  const base = isObject(doc) ? doc : {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: feedUpdatedAt,
    updatedBy: 'qq2 token-maxing tracker',
  };
  return { ...base, accounts, feedUpdatedAt, feedSource: 'qq2' };
};
