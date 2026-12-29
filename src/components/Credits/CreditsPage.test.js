import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CreditsPage from './CreditsPage';
import { AuthUserContext } from '../Session';
import { subscribeAiCredits } from '../Firebase/creditsService';
import { fetchCreditsFeed } from '../Firebase/creditsFeed';
import { normalizeCredits, toMillis } from './aiCreditsSchema';
import { formatCountdown } from './creditsFormat';
import { expirationOf, urgencyOf } from './creditsExpiry';

jest.mock('../Firebase/firebaseClient', () => ({ auth: { currentUser: null } }));
jest.mock('../Firebase/creditsService', () => ({ subscribeAiCredits: jest.fn() }));
jest.mock('../Firebase/creditsFeed', () => ({
  ...jest.requireActual('../Firebase/creditsFeed'),
  FEED_URL: 'https://example.com/credits.json',
  fetchCreditsFeed: jest.fn(),
}));

const NOW = Date.parse('2026-12-24T23:30:00Z');
const unsubscribe = jest.fn();
let emit;
let fail;
let publishFeed;

beforeEach(() => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(NOW);
  fetchCreditsFeed.mockImplementation(() => new Promise((resolve) => {
    publishFeed = resolve;
  }));
  unsubscribe.mockClear();
  subscribeAiCredits.mockReset();
  subscribeAiCredits.mockImplementation((cb, onError) => {
    emit = (data, meta = { fromCache: false }) => act(() => cb(data, meta));
    fail = (error) => act(() => onError(error));
    return unsubscribe;
  });
});

afterEach(() => {
  jest.useRealTimers();
});

const SignInProbe = () => <div>from: {useLocation().state?.from}</div>;

const renderAs = (authUser) =>
  render(
    <AuthUserContext.Provider value={authUser}>
      <MemoryRouter initialEntries={['/credits']}>
        <Routes>
          <Route path="/credits" element={<CreditsPage />} />
          <Route path="/signin" element={<SignInProbe />} />
        </Routes>
      </MemoryRouter>
    </AuthUserContext.Provider>,
  );
const renderAsEmail = (email) => renderAs({ auth: true, loading: false, user: { email } });
const renderAsAndrew = () => renderAsEmail('andrew.theiss@gmail.com');

const cardOf = (provider) => screen.getByRole('heading', { name: provider }).closest('li');
const docWith = (account) => ({
  schemaVersion: 1,
  updatedAt: '2026-12-24T23:25:00Z',
  accounts: [{ provider: 'Test', category: 'personal', ...account }],
});

// The documented example must stay valid, so test with it.
const exampleDoc = () => {
  const markdown = fs.readFileSync(path.join(process.cwd(), 'CREDITS_SCHEMA.md'), 'utf8');
  return JSON.parse(markdown.split('## Example')[1].match(/```json\r?\n([\s\S]*?)```/)[1]);
};

test('renders nothing while the auth state is loading', () => {
  const { container } = renderAs({ auth: false, loading: true, user: null });
  expect(container).toBeEmptyDOMElement();
  expect(subscribeAiCredits).not.toHaveBeenCalled();
});

test('signed-out visitors get a sign-in link that returns to /credits', () => {
  renderAs({ auth: false, loading: false, user: null });
  expect(screen.getByText('Sign in to view AI credits')).toBeInTheDocument();
  expect(subscribeAiCredits).not.toHaveBeenCalled();
  expect(fetchCreditsFeed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
  expect(screen.getByText('from: /credits')).toBeInTheDocument();
});

test('other signed-in users are turned away without a Firestore subscription', () => {
  renderAsEmail('cnufable7@gmail.com');
  expect(screen.getByRole('alert')).toHaveTextContent(/unauthorized/i);
  expect(subscribeAiCredits).not.toHaveBeenCalled();
  expect(fetchCreditsFeed).not.toHaveBeenCalled();
});

test('polls qq2 every five minutes, falls back to Firestore on failure and stops on leave', async () => {
  const { unmount } = renderAsAndrew();
  emit(docWith({ id: 'test', usage: { remaining: 50, unit: 'requests' } }));
  await act(async () => {
    publishFeed([{ id: 'test', remaining: 25, updated_at: '2026-12-24T23:30:00Z' }]);
  });
  expect(screen.getByText('qq2 feed updated Dec 24, 2026, 3:30 PM PT')).toBeInTheDocument();
  expect(screen.getByText('25 requests remaining')).toBeInTheDocument();

  fetchCreditsFeed.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { jest.advanceTimersByTime(5 * 60 * 1000); });
  expect(fetchCreditsFeed).toHaveBeenCalledTimes(2);
  expect(screen.getByText('qq2 feed unavailable; showing last published data')).toBeInTheDocument();
  expect(screen.getByText('50 requests remaining')).toBeInTheDocument();

  unmount();
  jest.advanceTimersByTime(5 * 60 * 1000);
  expect(fetchCreditsFeed).toHaveBeenCalledTimes(2);
});

test('shows qq2 accounts when the Firestore listener fails', async () => {
  renderAsAndrew();
  fail({ code: 'unavailable' });
  await act(async () => { publishFeed([{ id: 'new', provider: 'New provider' }]); });
  expect(screen.getByRole('heading', { name: 'New provider' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Andrew sees the documented example, live updates, and unsubscribes on leave', () => {
  const { unmount } = renderAsEmail('Andrew.Theiss@gmail.com');
  const doc = exampleDoc();
  emit(doc);

  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(doc.accounts.length);
  expect(screen.getByText('Last updated: Dec 24, 2026, 3:25 PM PT')).toBeInTheDocument();
  expect(screen.getByText('by grok-bot')).toBeInTheDocument();
  expect(screen.queryByText(/stale/i)).not.toBeInTheDocument();

  expect(within(cardOf('Grok Bot')).getByRole('progressbar', { name: 'Grok Bot usage' })).toHaveAttribute('aria-valuenow', '50');
  expect(within(cardOf('Grok Bot')).getByText('resets in 1d 6h 50m')).toBeInTheDocument();
  expect(within(cardOf('LM Studio')).getByText('Unlimited')).toBeInTheDocument();
  expect(within(cardOf('Google AI Pro')).getByText('Not exposed')).toBeInTheDocument();
  expect(within(cardOf('Kiro')).getByText(/^expires in 38d/)).toBeInTheDocument();
  expect(within(cardOf('Claude Code')).getByText('school@example.edu')).toBeInTheDocument();

  emit({ ...doc, accounts: [{ ...doc.accounts[0], provider: 'Renamed Bot' }] });
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Renamed Bot' })).toBeInTheDocument();

  unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

test('category buttons filter accounts and unknown categories land in Other', () => {
  renderAsAndrew();
  emit({
    accounts: [
      { provider: 'Mine', category: 'personal' },
      { provider: 'Mystery', category: 'constructor' },
    ],
  });
  fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
  expect(screen.getByText('Mystery')).toBeInTheDocument();
  expect(screen.queryByText('Mine')).not.toBeInTheDocument();

  // "Other" disappears with its last account; the page falls back to All.
  emit({ accounts: [{ provider: 'Mine', category: 'personal' }] });
  expect(screen.getByText('Mine')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(screen.getByRole('button', { name: /^School/ }));
  expect(screen.getByText('No accounts in this category.')).toBeInTheDocument();
});

test('countdowns tick and report a reset that has passed', () => {
  renderAsAndrew();
  emit(docWith({ reset: { cadence: 'daily', nextResetAt: '2026-12-24T23:30:02Z' } }));
  expect(screen.getByText('resets in 2s')).toBeInTheDocument();
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(screen.getByText('resets in 1s')).toBeInTheDocument();
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(screen.getByText('reset passed — awaiting refresh')).toBeInTheDocument();
});

test('flags stale data', () => {
  renderAsAndrew();
  emit({ ...docWith({}), updatedAt: '2026-12-24T21:00:00Z', staleAfterHours: 2 });
  expect(screen.getByText(/stale: no update in over 2h/i)).toBeInTheDocument();
});

test('explains a missing document, but not before the server has answered', () => {
  renderAsAndrew();
  emit(null, { fromCache: true });
  expect(screen.getByText(/waiting for ai credits data/i)).toBeInTheDocument();
  emit(null);
  expect(screen.getByText(/no ai credits data yet/i)).toBeInTheDocument();
});

test('explains a permission error and can retry', () => {
  renderAsAndrew();
  fail({ code: 'permission-denied' });
  expect(screen.getByRole('alert')).toHaveTextContent(/denied access/i);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(subscribeAiCredits).toHaveBeenCalledTimes(2);
  emit(docWith({}));
  expect(screen.getByText('Test')).toBeInTheDocument();
});

test('renders what it can from a newer schema', () => {
  renderAsAndrew();
  emit({ ...docWith({ futureField: { a: 1 } }), schemaVersion: 2 });
  expect(screen.getByText(/uses schema version 2/i)).toBeInTheDocument();
  expect(screen.getByText('Test')).toBeInTheDocument();
});

test.each([
  {},
  { accounts: 'nope', categories: 7, updatedAt: {}, overallStatus: [] },
  { accounts: [null, 3, 'x', []], categories: [null, {}] },
  {
    updatedAt: 'garbage',
    staleAfterHours: -1,
    accounts: [
      {},
      { usage: 'x', reset: 5, models: {}, alerts: [null, {}], status: {}, expiresAt: 1e300 },
      { id: 'dup', usage: { usedPercent: 250, limit: 0, used: 'abc' }, sourceUrl: 'javascript:alert(1)' },
      { id: 'dup', provider: { a: 1 }, notes: { b: 2 }, account: [], plan: true },
    ],
  },
])('survives malformed data %#', (data) => {
  renderAsAndrew();
  emit(data);
  expect(screen.getByText('Last updated: unknown')).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

test('reads every timestamp form and derives missing usage numbers', () => {
  const expected = Date.parse('2026-12-24T23:25:00Z');
  expect(toMillis('2026-12-24T23:25:00Z')).toBe(expected);
  expect(toMillis('2026-12-24T23:25:00')).toBe(expected);
  expect(toMillis('2026-12-24T15:25:00-08:00')).toBe(expected);
  expect(toMillis({ seconds: expected / 1000, nanoseconds: 0 })).toBe(expected);
  expect(toMillis(null)).toBeNull();

  const usageOf = (usage) => normalizeCredits(docWith({ usage })).accounts[0].usage;
  expect(usageOf({ used: 25, limit: 100 })).toMatchObject({ usedPercent: 25, remaining: 75 });
  expect(usageOf({ remaining: 25, limit: 100 })).toMatchObject({ usedPercent: 75, used: 75 });
  expect(usageOf({ used: 5, limit: 0 }).usedPercent).toBeNull();
});

test('formats countdowns', () => {
  expect(formatCountdown(((24 + 7) * 60 + 12) * 60000)).toBe('1d 7h 12m');
  expect(formatCountdown(60 * 60000)).toBe('1h 0m');
  expect(formatCountdown(61000)).toBe('1m 1s');
});

// ---- expiration / renewal bars, priority sort, and the "use before" strip ----

const H = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

const expiryAccounts = () => [
  // Monthly, 20 days out: healthy.
  { id: 'm', provider: 'Monthly Plan', category: 'personal', status: 'ok',
    reset: { cadence: 'monthly', nextResetAt: iso(NOW + 20 * 24 * H) } },
  // Weekly reset in 10h: urgent, 94% of the 7-day cycle elapsed.
  { id: 'w', provider: 'Weekly Bot', category: 'personal', status: 'ok',
    usage: { usedPercent: 40 },
    reset: { cadence: 'weekly', nextResetAt: iso(NOW + 10 * H) } },
  // Daily reset in 5h.
  { id: 'd', provider: 'Daily Free', category: 'promo', status: 'ok',
    usage: { remaining: 50, limit: 50, unit: 'requests' },
    reset: { cadence: 'daily', nextResetAt: iso(NOW + 5 * H) } },
  // Promo expiring at midnight PT.
  { id: 'p', provider: 'Promo Credit', category: 'promo', status: 'ok',
    usage: { remaining: 100, unit: 'USD' },
    reset: { cadence: 'none' }, expiresAt: '2027-01-21T08:00:00Z' },
  // Monthly, 5 days out: amber.
  { id: 'a', provider: 'Amber Month', category: 'school', status: 'ok',
    reset: { cadence: 'monthly', nextResetAt: iso(NOW + 5 * 24 * H) } },
  { id: 'l', provider: 'Local GPUs', category: 'local', status: 'ok',
    usage: { unlimited: true }, reset: { cadence: 'none' } },
  { id: 'u', provider: 'Unknown Reset', category: 'school', status: 'ok',
    reset: { cadence: 'rolling', nextResetAt: null } },
  { id: 'x', provider: 'Canceled Plan', category: 'personal', status: 'disabled',
    reset: { cadence: 'monthly', nextResetAt: iso(NOW + 1 * H) } },
];

const cardNames = () =>
  screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

test('expiration bar shows the PT deadline, countdown, progress and urgency', () => {
  renderAsAndrew();
  emit({ accounts: expiryAccounts() });

  const weekly = within(cardOf('Weekly Bot'));
  expect(weekly.getByText('Resets Dec 25, 2026, 1:30 AM PT')).toBeInTheDocument();
  expect(weekly.getByText('10h 0m left')).toBeInTheDocument();
  const weeklyBar = weekly.getByRole('progressbar', { name: 'Weekly Bot time until renewal' });
  // 7-day cycle, 10h left -> (168 - 10) / 168 = 94%.
  expect(weeklyBar).toHaveAttribute('aria-valuenow', '94');
  expect(weeklyBar).toHaveAttribute('data-urgency', 'urgent');
  expect(weekly.getByText(/unused credit will be lost/)).toBeInTheDocument();

  const daily = within(cardOf('Daily Free'));
  expect(daily.getByRole('progressbar', { name: 'Daily Free time until renewal' }))
    .toHaveAttribute('aria-valuenow', '79');
  expect(daily.getByRole('progressbar', { name: 'Daily Free time until renewal' })
    ).toHaveAttribute('data-urgency', 'urgent');

  const promo = within(cardOf('Promo Credit'));
  expect(promo.getByText('Expires Jan 21, 2027')).toBeInTheDocument();
  const promoBar = promo.getByRole('progressbar', { name: 'Promo Credit time until expiration' });
  expect(promoBar).toHaveAttribute('data-urgency', 'ok');

  const amber = within(cardOf('Amber Month')).getByRole('progressbar', { name: /renewal/ });
  expect(amber).toHaveAttribute('data-urgency', 'soon');

  const monthly = within(cardOf('Monthly Plan')).getByRole('progressbar', { name: /renewal/ });
  expect(monthly).toHaveAttribute('aria-valuenow', '33');
  expect(monthly).toHaveAttribute('data-urgency', 'ok');

  expect(within(cardOf('Local GPUs')).getByText('No rollover loss')).toBeInTheDocument();
  expect(within(cardOf('Local GPUs')).queryByRole('progressbar', { name: /renewal|expiration/ }))
    .not.toBeInTheDocument();
  expect(within(cardOf('Unknown Reset')).getByText(/No expiry · reset date unknown/)).toBeInTheDocument();
});

test('urgency tiers follow the cadence', () => {
  expect(urgencyOf('daily', 5 * H)).toBe('urgent');
  expect(urgencyOf('daily', 12 * H)).toBe('soon');
  expect(urgencyOf('weekly', 20 * H)).toBe('urgent');
  expect(urgencyOf('weekly', 3 * 24 * H)).toBe('soon');
  expect(urgencyOf('monthly', 2 * 24 * H)).toBe('urgent');
  expect(urgencyOf('promo', 2 * 24 * H)).toBe('urgent');
  expect(urgencyOf('monthly', 6 * 24 * H)).toBe('soon');
  expect(urgencyOf('monthly', 8 * 24 * H)).toBe('ok');
  expect(urgencyOf('weekly', -1)).toBe('passed');
});

test('explicit cycleStartAt drives the progress percentage', () => {
  const [account] = normalizeCredits({
    accounts: [{
      provider: 'Custom',
      cycleStartAt: iso(NOW - 30 * H),
      reset: { cadence: 'weekly', nextResetAt: iso(NOW + 10 * H) },
    }],
  }).accounts;
  expect(Math.round(expirationOf(account, NOW).percent)).toBe(75);
});

test('defaults to expiring soonest, with non-expiring next and disabled last', () => {
  renderAsAndrew();
  emit({ accounts: expiryAccounts() });
  expect(screen.getByRole('button', { name: 'Expiring soonest' })).toHaveAttribute('aria-pressed', 'true');
  expect(cardNames()).toEqual([
    'Daily Free',
    'Weekly Bot',
    'Amber Month',
    'Monthly Plan',
    'Promo Credit',
    'Local GPUs',
    'Unknown Reset',
    'Canceled Plan',
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Category' }));
  expect(screen.getByRole('heading', { level: 2, name: 'Personal' })).toBeInTheDocument();
  expect(cardNames()).toEqual([
    'Monthly Plan', 'Weekly Bot', 'Canceled Plan',
    'Amber Month', 'Unknown Reset',
    'Daily Free', 'Promo Credit',
    'Local GPUs',
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Expiring soonest' }));
  fireEvent.click(screen.getByRole('button', { name: /^Promo/ }));
  expect(cardNames()).toEqual(['Daily Free', 'Promo Credit']);
});

test('priority strip lists the soonest active deadlines with remaining quota', () => {
  renderAsAndrew();
  emit({ accounts: expiryAccounts() });
  const strip = screen.getByRole('region', { name: 'Use before they expire' });
  const items = within(strip).getAllByRole('listitem');
  expect(items.map((li) => within(li).getByText(/./, { selector: '.cr-priority-name' }).textContent))
    .toEqual(['Daily Free', 'Weekly Bot', 'Amber Month', 'Monthly Plan']);
  expect(within(items[0]).getByText('50 requests left')).toBeInTheDocument();
  expect(within(items[0]).getByText('5h 0m left')).toBeInTheDocument();
  expect(within(items[1]).getByText('60% left')).toBeInTheDocument();
  expect(within(items[1]).getByText('Resets Dec 25, 2026, 1:30 AM PT')).toBeInTheDocument();
  expect(within(strip).queryByText('Canceled Plan')).not.toBeInTheDocument();
});

test('a reset that already passed is due now and sorts first', () => {
  renderAsAndrew();
  emit({ accounts: [
    { provider: 'Later', status: 'ok', reset: { cadence: 'daily', nextResetAt: iso(NOW + 3 * H) } },
    { provider: 'Overdue', status: 'ok', reset: { cadence: 'weekly', nextResetAt: iso(NOW - H) } },
  ] });
  expect(cardNames()).toEqual(['Overdue', 'Later']);
  expect(within(cardOf('Overdue')).getAllByText('Due now').length).toBeGreaterThan(0);
});
