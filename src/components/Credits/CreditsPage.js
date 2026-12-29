import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthUserContext } from '../Session';
import * as ROUTES from '../../constants/routes';
import { canViewCredits } from '../../constants/credits';
import { subscribeAiCredits } from '../Firebase/creditsService';
import { FEED_URL, fetchCreditsFeed, overlayFeed } from '../Firebase/creditsFeed';
import { SCHEMA_VERSION, normalizeCredits, toMillis } from './aiCreditsSchema';
import { formatAmount, formatCountdown, formatPacific, formatPercent } from './creditsFormat';
import {
  compareExpiringSoonest,
  expirationOf,
  priorityAccounts,
} from './creditsExpiry';
import './Credits.css';

const ALL = 'all';

const STATUS_LABELS = {
  ok: 'OK',
  warning: 'Warning',
  exhausted: 'Exhausted',
  disabled: 'Disabled',
  unknown: 'Unknown',
};

const CADENCE_LABELS = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  rolling: 'Rolling window',
  none: 'No reset',
};

/** One clock for the whole page; every countdown derives from it. */
const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

const StatusBadge = ({ status, prefix }) => (
  <span className={`cr-status cr-status-${status}`}>
    {prefix}
    {STATUS_LABELS[status]}
  </span>
);

const Usage = ({ usage, provider }) => {
  const { unlimited, usedPercent, used, limit, remaining, unit, display, live } = usage;
  const hasBar = !unlimited && usedPercent !== null;

  const facts = [];
  if (unlimited) {
    facts.push('Unlimited');
  } else {
    if (hasBar) {
      facts.push(`${formatPercent(usedPercent)} used`);
      facts.push(`${formatPercent(Math.max(0, 100 - usedPercent))} left`);
    }
    // For percent-based quotas the line above already says everything.
    if (unit !== 'percent' || !hasBar) {
      if (used !== null) {
        facts.push(
          limit !== null
            ? `${formatAmount(used)} of ${formatAmount(limit, unit)} used`
            : `${formatAmount(used, unit)} used`,
        );
      } else if (limit !== null) {
        facts.push(`Limit ${formatAmount(limit, unit)}`);
      }
      if (remaining !== null) facts.push(`${formatAmount(remaining, unit)} remaining`);
    }
  }
  // "Live reading" says nothing useful about an unlimited or unexposed quota.
  const showLive = live !== null && !unlimited && (facts.length > 0 || Boolean(display));
  if (facts.length === 0 && !display) facts.push('Not exposed');

  let level = 'ok';
  if (usedPercent >= 100) level = 'exhausted';
  else if (usedPercent >= 80) level = 'warning';

  return (
    <div className="cr-usage">
      {hasBar && (
        <div
          className="cr-bar"
          role="progressbar"
          aria-label={`${provider} usage`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(100, usedPercent))}
          aria-valuetext={`${formatPercent(usedPercent)} used`}
        >
          <div
            className={`cr-bar-fill cr-bar-${level}`}
            style={{ width: `${Math.min(100, usedPercent)}%` }}
          />
        </div>
      )}
      {facts.length > 0 && <p className="cr-usage-facts">{facts.join(' · ')}</p>}
      {display && <p className="cr-usage-display">{display}</p>}
      {showLive && (
        <p className="cr-muted">{live ? 'Live reading' : 'Not a live reading'}</p>
      )}
    </div>
  );
};

const Reset = ({ cadence, nextResetAt, now }) => {
  if (!cadence && nextResetAt === null) return null;
  return (
    <div className="cr-row">
      <dt>Reset</dt>
      <dd>
        {cadence && <div>{CADENCE_LABELS[cadence]}</div>}
        {nextResetAt !== null && (
          <>
            <div className="cr-countdown">
              {nextResetAt > now
                ? `resets in ${formatCountdown(nextResetAt - now)}`
                : 'reset passed — awaiting refresh'}
            </div>
            <div className="cr-muted">{formatPacific(nextResetAt)}</div>
          </>
        )}
      </dd>
    </div>
  );
};


const URGENCY_WORDS = {
  urgent: 'Use soon',
  soon: 'Coming up',
  ok: 'On track',
  passed: 'Due now',
};

const countdownLabel = (info) => {
  if (info.passed) return info.kind === 'expiry' ? 'Expired' : 'Due now';
  return `${formatCountdown(info.msLeft)} left`;
};

const remainingLabel = (account) => {
  const { unlimited, usedPercent, remaining, unit } = account.usage;
  if (unlimited) return 'Unlimited';
  if (remaining !== null && unit !== 'percent') return `${formatAmount(remaining, unit)} left`;
  if (usedPercent !== null) return `${formatPercent(Math.max(0, 100 - usedPercent))} left`;
  return 'Remaining unknown';
};

/** Time-until-rollover bar: fills up as the reset or expiry gets closer. */
const ExpirationBar = ({ account, now }) => {
  const info = expirationOf(account, now);
  if (!info) {
    const local = account.category === 'local' || account.usage.unlimited;
    return (
      <p className="cr-noexpiry">
        {local ? 'No rollover loss' : 'No expiry'}
        {account.cadence && account.cadence !== 'none' && account.nextResetAt === null
          ? ' · reset date unknown'
          : ''}
      </p>
    );
  }
  const highlight = info.urgency === 'urgent' && info.unspent && !info.passed;
  const pct = Math.round(info.percent);
  return (
    <div
      className={`cr-expiry cr-expiry-${info.urgency}${highlight ? ' cr-expiry-highlight' : ''}`}
    >
      <div className="cr-expiry-head">
        <span className="cr-expiry-label">{info.label}</span>
        <span className="cr-expiry-left">{countdownLabel(info)}</span>
      </div>
      <div
        className="cr-expiry-bar"
        data-urgency={info.urgency}
        role="progressbar"
        aria-label={`${account.provider} time until ${info.kind === 'expiry' ? 'expiration' : 'renewal'}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}% of the cycle elapsed, ${countdownLabel(info)}`}
      >
        <div className="cr-expiry-fill" style={{ width: `${info.percent}%` }} />
      </div>
      <p className="cr-expiry-foot">
        <span>{URGENCY_WORDS[info.urgency]}</span>
        {highlight && <span className="cr-expiry-burn"> · unused credit will be lost</span>}
        <span className="cr-expiry-cycle"> · {pct}% of cycle elapsed</span>
      </p>
    </div>
  );
};

const PriorityStrip = ({ accounts, now }) => {
  const top = priorityAccounts(accounts, now, 4);
  if (top.length === 0) return null;
  return (
    <section className="cr-priority" aria-labelledby="cr-priority-title">
      <h2 id="cr-priority-title">Use before they expire</h2>
      <ol className="cr-priority-list">
        {top.map((account) => {
          const info = expirationOf(account, now);
          return (
            <li key={account.key} className={`cr-priority-item cr-expiry-${info.urgency}`}>
              <span className="cr-priority-name">{account.provider}</span>
              <span className="cr-priority-remaining">{remainingLabel(account)}</span>
              <span className="cr-priority-when">{info.label}</span>
              <span className="cr-priority-left">{countdownLabel(info)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

const AccountCard = ({ account, now, showCategory }) => (
  <li className={`cr-card cr-card-${account.status}`}>
    <div className="cr-card-head">
      <h3>{account.provider}</h3>
      <StatusBadge status={account.status} />
    </div>
    {account.account && <p className="cr-account">{account.account}</p>}
    {account.plan && <p className="cr-plan">{account.plan}</p>}

    {showCategory && <p className="cr-card-category">{account.categoryLabel}</p>}

    <ExpirationBar account={account} now={now} />

    <Usage usage={account.usage} provider={account.provider} />

    {account.alerts.length > 0 && (
      <ul className="cr-alerts" aria-label={`${account.provider} alerts`}>
        {account.alerts.map((alert, i) => <li key={i}>{alert}</li>)}
      </ul>
    )}

    <dl className="cr-details">
      <Reset cadence={account.cadence} nextResetAt={account.nextResetAt} now={now} />
      {account.expiresAt !== null && (
        <div className="cr-row">
          <dt>Expires</dt>
          <dd>
            <div className="cr-countdown">
              {account.expiresAt > now
                ? `expires in ${formatCountdown(account.expiresAt - now)}`
                : 'expired'}
            </div>
            <div className="cr-muted">{formatPacific(account.expiresAt)}</div>
          </dd>
        </div>
      )}
      {account.models.length > 0 && (
        <div className="cr-row">
          <dt>Models</dt>
          <dd>{account.models.join(', ')}</dd>
        </div>
      )}
      {account.notes && (
        <div className="cr-row">
          <dt>Notes</dt>
          <dd className="cr-notes">{account.notes}</dd>
        </div>
      )}
    </dl>

    {(account.checkedAt !== null || account.sourceUrl) && (
      <p className="cr-card-foot cr-muted">
        {account.checkedAt !== null && <span>Checked {formatPacific(account.checkedAt)}</span>}
        {account.sourceUrl && (
          <a
            href={account.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${account.provider} source (opens in a new tab)`}
          >
            Source ↗
          </a>
        )}
      </p>
    )}
  </li>
);

const Dashboard = ({ data, fromCache, feedFailed }) => {
  const now = useNow();
  const [selected, setSelected] = useState(ALL);
  const [sort, setSort] = useState('expiring');
  const credits = useMemo(() => normalizeCredits(data), [data]);
  const { accounts, categories, updatedAt, updatedBy, staleAfterHours } = credits;
  const feedUpdatedAt = toMillis(data.feedUpdatedAt);

  // A live update can remove the category being viewed.
  const active = categories.some(({ id }) => id === selected) ? selected : ALL;
  const groups = categories
    .map((category) => ({
      ...category,
      accounts: accounts.filter((account) => account.category === category.id),
    }));
  const visible = active === ALL
    ? groups.filter((group) => group.accounts.length > 0)
    : groups.filter((group) => group.id === active);
  const inScope = active === ALL ? accounts : accounts.filter((a) => a.category === active);
  const flat = [...inScope].sort(compareExpiringSoonest(now));

  const stale = updatedAt !== null && now - updatedAt > staleAfterHours * 60 * 60 * 1000;

  return (
    <>
      <div className="cr-meta" role="status">
        <StatusBadge status={credits.overallStatus} prefix="Overall: " />
        <span>Last updated: {updatedAt !== null ? formatPacific(updatedAt) : 'unknown'}</span>
        {updatedBy && <span>by {updatedBy}</span>}
        {feedUpdatedAt !== null && feedUpdatedAt !== updatedAt && (
          <span>qq2 feed updated {formatPacific(feedUpdatedAt)}</span>
        )}
        {feedFailed && <span>qq2 feed unavailable; showing last published data</span>}
        {stale && (
          <span className="cr-stale">Stale: no update in over {formatAmount(staleAfterHours)}h</span>
        )}
      </div>
      {credits.summary && <p className="cr-summary">{credits.summary}</p>}

      <PriorityStrip accounts={accounts} now={now} />

      {fromCache && (
        <p className="cr-notice">Showing the copy saved in this browser; waiting for the server.</p>
      )}
      {credits.newerSchema && (
        <p className="cr-notice">
          This data uses schema version {credits.schemaVersion}; this page understands
          version {SCHEMA_VERSION}, so some details may be missing.
        </p>
      )}
      {credits.accountsMalformed && (
        <p className="cr-notice">The account list is missing or malformed.</p>
      )}
      {credits.skippedAccounts > 0 && (
        <p className="cr-notice">Skipped {credits.skippedAccounts} malformed account entries.</p>
      )}

      <div className="cr-filters" role="group" aria-label="Filter by category">
        {[{ id: ALL, label: 'All', accounts }, ...groups].map((category) => (
          <button
            key={category.id}
            type="button"
            aria-pressed={active === category.id}
            onClick={() => setSelected(category.id)}
          >
            {category.label} <span className="cr-count">{category.accounts.length}</span>
          </button>
        ))}
      </div>

      <div className="cr-sort" role="group" aria-label="Sort accounts">
        <span className="cr-sort-label">Sort</span>
        {[
          ['expiring', 'Expiring soonest'],
          ['category', 'Category'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={sort === id}
            onClick={() => setSort(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {accounts.length === 0 && !credits.accountsMalformed && (
        <p className="cr-muted">No accounts have been reported yet.</p>
      )}
      {sort === 'expiring' ? (
        <section className="cr-group" aria-labelledby="cr-group-expiring">
          <h2 id="cr-group-expiring">Expiring soonest</h2>
          {flat.length > 0 ? (
            <ul className="cr-grid">
              {flat.map((account) => (
                <AccountCard key={account.key} account={account} now={now} showCategory />
              ))}
            </ul>
          ) : (
            <p className="cr-muted">No accounts in this category.</p>
          )}
        </section>
      ) : (
        visible.map((group) => (
          <section key={group.id} className="cr-group" aria-labelledby={`cr-group-${group.id}`}>
            <h2 id={`cr-group-${group.id}`}>{group.label}</h2>
            {group.accounts.length > 0 ? (
              <ul className="cr-grid">
                {group.accounts.map((account) => (
                  <AccountCard key={account.key} account={account} now={now} />
                ))}
              </ul>
            ) : (
              <p className="cr-muted">No accounts in this category.</p>
            )}
          </section>
        ))
      )}
    </>
  );
};

const LOADING = { phase: 'loading' };

/** Only Andrew opens the Firestore listener and polls the feed. */
const LiveCredits = () => {
  const [state, setState] = useState(LOADING);
  const [attempt, setAttempt] = useState(0);
  const [feed, setFeed] = useState(null);

  useEffect(() => {
    setState(LOADING);
    return subscribeAiCredits(
      (data, meta) => setState({ phase: 'ready', data, fromCache: Boolean(meta?.fromCache) }),
      // Firestore ends the listener after an error; "Try again" opens a new one.
      (error) => setState({ phase: 'error', code: error?.code }),
    );
  }, [attempt]);

  useEffect(() => {
    if (!FEED_URL) return;
    let active = true;
    const poll = async () => {
      try {
        const entries = await fetchCreditsFeed();
        if (active) setFeed({ entries });
      } catch {
        if (active) setFeed({ failed: true });
      }
    };
    poll();
    const timer = setInterval(poll, 5 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const data = feed?.entries ? overlayFeed(state.data, feed.entries) : state.data;
  if (data) {
    return <Dashboard data={data} fromCache={Boolean(state.data && state.fromCache)} feedFailed={feed?.failed} />;
  }
  if (state.phase === 'error') {
    return (
      <div className="cr-message" role="alert">
        <p>
          {state.code === 'permission-denied'
            ? 'Firestore denied access to the AI credits data. The deployed rules may not include aiCredits yet.'
            : 'Could not load the AI credits data.'}
        </p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
      </div>
    );
  }
  // An empty cache says "no document" before the server has answered.
  if (state.phase === 'loading' || state.fromCache) {
    return <p className="cr-message" role="status">Waiting for AI credits data...</p>;
  }
  return (
    <p className="cr-message" role="status">
      No AI credits data yet. This page fills in as soon as Grok Bot publishes its first update.
    </p>
  );
};

const CreditsPage = () => {
  const authUser = useContext(AuthUserContext);
  if (!authUser || authUser.loading) return null;

  let content;
  if (!authUser.auth) {
    content = (
      <div className="cr-message">
        <p>Sign in to view AI credits</p>
        <Link className="cr-signin" to={ROUTES.SIGNIN} state={{ from: ROUTES.CREDITS }}>
          Sign in
        </Link>
      </div>
    );
  } else if (!canViewCredits(authUser.user?.email)) {
    content = (
      <p className="cr-message" role="alert">
        Unauthorized: this account does not have access to this page.
      </p>
    );
  } else {
    content = <LiveCredits />;
  }

  return (
    <div className="credits-page">
      <h1>AI Credits</h1>
      {content}
    </div>
  );
};

export default CreditsPage;
