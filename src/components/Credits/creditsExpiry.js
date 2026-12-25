// Use-it-or-lose-it deadlines for the credits page: when does the current
// allowance reset or expire, how far through that cycle are we, and how urgent
// is it to spend what is left. Times are epoch ms.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CYCLE_LENGTH = {
  daily: DAY,
  weekly: 7 * DAY,
  monthly: 30 * DAY,
  rolling: 30 * DAY,
  none: 30 * DAY,
};

const PT_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const PT_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hour: 'numeric',
  minute: '2-digit',
});

const isMidnightPacific = (ms) => PT_TIME.format(ms) === '12:00 AM';

/** "Dec 25, 10:20 PM PT"; a midnight-PT moment drops the time: "Jan 21, 2027". */
export const formatDeadlinePacific = (ms, { withTime = true } = {}) => {
  const day = PT_DAY.format(ms);
  if (!withTime || isMidnightPacific(ms)) return day;
  return `${day}, ${PT_TIME.format(ms)} PT`;
};

export const isInactive = (account) => account.status === 'disabled';

/**
 * The effective deadline is the earliest of nextResetAt and expiresAt. A reset
 * that has already passed still counts (it is "due now" until the next refresh
 * publishes the following reset); an expiry that passed is simply over.
 */
export const deadlineOf = (account, now) => {
  const candidates = [];
  if (account.nextResetAt !== null && account.nextResetAt !== undefined) {
    candidates.push({ at: account.nextResetAt, kind: 'reset' });
  }
  if (
    account.expiresAt !== null &&
    account.expiresAt !== undefined &&
    account.expiresAt > now
  ) {
    candidates.push({ at: account.expiresAt, kind: 'expiry' });
  }
  if (candidates.length === 0) {
    // Only a passed expiry: nothing left to use, but say so.
    if (account.expiresAt !== null && account.expiresAt !== undefined) {
      return { at: account.expiresAt, kind: 'expiry', passed: true };
    }
    return null;
  }
  candidates.sort((a, b) => a.at - b.at || (a.kind === 'expiry' ? -1 : 1));
  const first = candidates[0];
  return { ...first, passed: first.at <= now };
};

const cycleKind = (account, deadline) => {
  if (deadline.kind === 'expiry') return 'promo';
  return account.cadence || 'none';
};

/** Urgency tier: 'urgent' | 'soon' | 'ok' | 'passed'. */
export const urgencyOf = (kind, msLeft) => {
  if (msLeft <= 0) return 'passed';
  if (kind === 'daily') {
    if (msLeft <= 6 * HOUR) return 'urgent';
    return 'soon';
  }
  if (kind === 'weekly') {
    if (msLeft <= DAY) return 'urgent';
    return msLeft <= 7 * DAY ? 'soon' : 'ok';
  }
  if (msLeft <= 3 * DAY) return 'urgent';
  if (msLeft <= 7 * DAY) return 'soon';
  return 'ok';
};

/** True when the account is usable and not known to be fully spent. */
export const hasUnspent = (account) => {
  if (isInactive(account) || account.status === 'exhausted') return false;
  const { unlimited, usedPercent, remaining } = account.usage;
  if (unlimited) return true;
  if (remaining !== null && remaining !== undefined) return remaining > 0;
  if (usedPercent !== null && usedPercent !== undefined) return usedPercent < 100;
  return true; // unknown usage: assume there may be something left
};

export const expirationOf = (account, now) => {
  const deadline = deadlineOf(account, now);
  if (!deadline) return null;
  const kind = cycleKind(account, deadline);
  const length = CYCLE_LENGTH[account.cadence] || 30 * DAY;
  const windowLength = deadline.kind === 'expiry' && !account.cadence ? 30 * DAY : length;
  let start = account.cycleStartAt;
  if (start === null || start === undefined || start >= deadline.at) {
    start = deadline.at - (deadline.kind === 'expiry' ? 30 * DAY : windowLength);
  }
  const span = deadline.at - start;
  const raw = span > 0 ? ((now - start) / span) * 100 : 100;
  const percent = Math.max(0, Math.min(100, raw));
  const msLeft = deadline.at - now;
  const urgency = urgencyOf(kind, msLeft);
  const verb = deadline.kind === 'expiry' ? 'Expires' : 'Resets';
  return {
    at: deadline.at,
    kind: deadline.kind,
    cycle: kind,
    passed: deadline.passed,
    msLeft,
    percent,
    urgency,
    unspent: hasUnspent(account),
    label: `${verb} ${formatDeadlinePacific(deadline.at, { withTime: deadline.kind === 'reset' })}`,
  };
};

/**
 * Sort buckets for "Expiring soonest":
 * 0 active with a deadline, 1 active without one, 2 disabled.
 */
export const sortBucket = (account, now) => {
  if (isInactive(account)) return 2;
  const info = expirationOf(account, now);
  if (!info) return 1;
  // A passed expiry is over; a passed reset is due now and stays on top.
  if (info.passed && info.kind === 'expiry') return 1;
  return 0;
};

export const compareExpiringSoonest = (now) => (a, b) => {
  const ba = sortBucket(a, now);
  const bb = sortBucket(b, now);
  if (ba !== bb) return ba - bb;
  if (ba === 0) {
    const da = expirationOf(a, now).at;
    const db = expirationOf(b, now).at;
    if (da !== db) return da - db;
  }
  return 0; // stable: keeps document order otherwise
};

export const priorityAccounts = (accounts, now, limit = 4) =>
  accounts
    .filter((account) => sortBucket(account, now) === 0)
    .sort(compareExpiringSoonest(now))
    .slice(0, limit);
