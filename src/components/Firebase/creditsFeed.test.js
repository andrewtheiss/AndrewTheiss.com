import { overlayFeed } from './creditsFeed';
import { normalizeCredits } from '../Credits/aiCreditsSchema';

const earlier = '2026-12-24T21:00:00Z';
const later = '2026-12-24T22:00:00Z';

test('overlays by id without changing the snapshot or replacing account details', () => {
  const account = {
    id: 'a', provider: 'Original', plan: 'Pro', status: 'ok',
    usage: { remaining: 80, limit: 100, usedPercent: 20, display: '80 left', live: true },
    reset: { cadence: 'daily', nextResetAt: earlier },
  };
  const doc = { updatedAt: earlier, accounts: [{ id: 'b' }, account] };
  const result = overlayFeed(doc, [{
    id: 'a', provider: 'Other', plan: 'Free', status: 'exhausted',
    remaining: 0, unit: 'requests', expires_at: later, resets_at: later, updated_at: later,
  }]);

  expect(result).not.toBe(doc);
  expect(result.updatedAt).toBe(earlier);
  expect(result.accounts).toEqual([{ id: 'b' }, {
    ...account, status: 'exhausted', expiresAt: later,
    usage: { remaining: 0, limit: 100, unit: 'requests', live: true },
    reset: { cadence: 'daily', nextResetAt: later },
  }]);
  expect(normalizeCredits(result).accounts[1].usage.usedPercent).toBe(100);
  expect(doc.accounts[1].usage).toMatchObject({ remaining: 80, usedPercent: 20, display: '80 left' });
  expect(doc.accounts[1].reset.nextResetAt).toBe(earlier);
});

test('fills an absent plan and keeps published readings when feed fields are missing or invalid', () => {
  const account = {
    id: 'a', status: 'ok', expiresAt: later,
    usage: { limit: 10, unit: 'USD', usedPercent: 20, display: '8 left' },
  };
  const result = overlayFeed({ accounts: [account] }, [{
    id: 'a', plan: 'Pro', status: 'bad', expires_at: 'invalid',
    remaining: null, limit: Infinity, used: '5', unit: '  ',
  }]);
  expect(result.accounts).toEqual([{ ...account, plan: 'Pro' }]);
});

test('appends new accounts and records the latest update regardless of feed order', () => {
  const doc = { accounts: [{ id: 'a' }] };
  const result = overlayFeed(doc, [
    { id: 'b', provider: 'New', category: 'school', plan: 'Free', used: 5, limit: 10,
      status: 'ok', expires_at: later, updated_at: later },
    { provider: 'Promo', remaining: 10, updated_at: earlier },
  ]);
  expect(result).toMatchObject({
    feedSource: 'qq2', feedUpdatedAt: later,
    accounts: [
      { id: 'a' },
      { id: 'b', provider: 'New', category: 'school', plan: 'Free', usage: { used: 5, limit: 10 },
        status: 'ok', expiresAt: later },
      { provider: 'Promo', category: 'promo', usage: { remaining: 10 } },
    ],
  });
  expect(doc.accounts).toHaveLength(1);
});

test('builds a standalone document from the feed', () => {
  expect(overlayFeed(null, [{ provider: 'Test', updated_at: later }])).toMatchObject({
    schemaVersion: 1, updatedAt: later, updatedBy: 'qq2 token-maxing tracker',
    feedUpdatedAt: later, feedSource: 'qq2', accounts: [{ provider: 'Test' }],
  });
});

test('ignores malformed feeds and entries', () => {
  expect(overlayFeed(null, {}).accounts).toEqual([]);
  expect(overlayFeed({ accounts: 'bad' }, null).accounts).toEqual([]);
  const feed = [null, 1, 'bad', [], {}, { provider: {} }, { provider: 'Valid', updated_at: [] }];
  expect(overlayFeed(null, feed)).toMatchObject({
    accounts: [{ provider: 'Valid' }], feedUpdatedAt: null,
  });
});

const fetcherFor = (url) => {
  const env = process.env;
  let fetcher;
  try {
    process.env = { ...env, REACT_APP_CREDITS_FEED_URL: url };
    jest.isolateModules(() => {
      fetcher = require('./creditsFeed').fetchCreditsFeed;
    });
  } finally {
    process.env = env;
  }
  return fetcher;
};

test.each(['', 'off'])('disables the feed for %j', async (url) => {
  await expect(fetcherFor(url)()).resolves.toBeNull();
});

test('fetches uncached object entries and rejects non-array responses', async () => {
  const url = 'https://example.com/credits.json';
  const fetchCreditsFeed = fetcherFor(url);
  const original = global.fetch;
  const entry = { provider: 'Test' };
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => [null, [], 1, entry] })
    .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
  try {
    await expect(fetchCreditsFeed()).resolves.toEqual([entry]);
    expect(global.fetch).toHaveBeenCalledWith(url, expect.objectContaining({
      cache: 'no-store', signal: expect.any(AbortSignal),
    }));
    await expect(fetchCreditsFeed()).rejects.toThrow(/array/);
  } finally {
    global.fetch = original;
  }
});
