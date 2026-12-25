import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CreditsPage from './CreditsPage';
import { AuthUserContext } from '../Session';
import { subscribeAiCredits } from '../Firebase/creditsService';
import { normalizeCredits, toMillis } from './aiCreditsSchema';
import { formatCountdown } from './creditsFormat';

jest.mock('../Firebase/creditsService', () => ({ subscribeAiCredits: jest.fn() }));

const NOW = Date.parse('2026-12-24T23:30:00Z');
const unsubscribe = jest.fn();
let emit;
let fail;

beforeEach(() => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(NOW);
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
  return JSON.parse(markdown.split('## Example')[1].match(/```json\n([\s\S]*?)```/)[1]);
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
  fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
  expect(screen.getByText('from: /credits')).toBeInTheDocument();
});

test('other signed-in users are turned away without a Firestore subscription', () => {
  renderAsEmail('cnufable7@gmail.com');
  expect(screen.getByRole('alert')).toHaveTextContent(/unauthorized/i);
  expect(subscribeAiCredits).not.toHaveBeenCalled();
});

test('Andrew sees the documented example, live updates, and unsubscribes on leave', () => {
  const { unmount } = renderAsEmail('Andrew.Theiss@gmail.com');
  const doc = exampleDoc();
  emit(doc);

  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(doc.accounts.length);
  expect(screen.getByText('Last updated: Dec 24, 2026, 3:25 PM PT')).toBeInTheDocument();
  expect(screen.getByText('by grok-bot')).toBeInTheDocument();
  expect(screen.queryByText(/stale/i)).not.toBeInTheDocument();

  expect(within(cardOf('Grok Bot')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  expect(within(cardOf('Grok Bot')).getByText('resets in 1d 6h 50m')).toBeInTheDocument();
  expect(within(cardOf('LM Studio')).getByText('Unlimited')).toBeInTheDocument();
  expect(within(cardOf('Google AI Pro')).getByText('Not exposed')).toBeInTheDocument();
  expect(within(cardOf('Kiro')).getByText(/^expires in 38d/)).toBeInTheDocument();
  expect(within(cardOf('Claude Code')).getByText('school@example.edu')).toBeInTheDocument();

  emit({ ...doc, accounts: [{ ...doc.accounts[0], provider: 'Renamed Bot' }] });
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
  expect(screen.getByText('Renamed Bot')).toBeInTheDocument();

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
