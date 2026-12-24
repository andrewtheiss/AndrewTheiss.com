import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthUserContext } from '../Session';
import * as ROUTES from '../../constants/routes';
import { canViewCredits } from '../../constants/credits';
import { subscribeAiCredits } from '../Firebase/creditsService';
import { SCHEMA_VERSION, normalizeCredits } from './aiCreditsSchema';
import { formatAmount, formatCountdown, formatPacific, formatPercent } from './creditsFormat';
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

const AccountCard = ({ account, now }) => (
  <li className={`cr-card cr-card-${account.status}`}>
    <div className="cr-card-head">
      <h3>{account.provider}</h3>
      <StatusBadge status={account.status} />
    </div>
    {account.account && <p className="cr-account">{account.account}</p>}
    {account.plan && <p className="cr-plan">{account.plan}</p>}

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

const Dashboard = ({ data, fromCache }) => {
  const now = useNow();
  const [selected, setSelected] = useState(ALL);
  const credits = useMemo(() => normalizeCredits(data), [data]);
  const { accounts, categories, updatedAt, updatedBy, staleAfterHours } = credits;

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
  const stale = updatedAt !== null && now - updatedAt > staleAfterHours * 60 * 60 * 1000;

  return (
    <>
      <div className="cr-meta" role="status">
        <StatusBadge status={credits.overallStatus} prefix="Overall: " />
        <span>Last updated: {updatedAt !== null ? formatPacific(updatedAt) : 'unknown'}</span>
        {updatedBy && <span>by {updatedBy}</span>}
        {stale && (
          <span className="cr-stale">Stale: no update in over {formatAmount(staleAfterHours)}h</span>
        )}
      </div>
      {credits.summary && <p className="cr-summary">{credits.summary}</p>}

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

      {accounts.length === 0 && !credits.accountsMalformed && (
        <p className="cr-muted">No accounts have been reported yet.</p>
      )}
      {visible.map((group) => (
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
      ))}
    </>
  );
};

const LOADING = { phase: 'loading' };

/** Mounted only for Andrew, so nobody else ever opens the Firestore listener. */
const LiveCredits = () => {
  const [state, setState] = useState(LOADING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setState(LOADING);
    return subscribeAiCredits(
      (data, meta) => setState({ phase: 'ready', data, fromCache: Boolean(meta?.fromCache) }),
      // Firestore ends the listener after an error; "Try again" opens a new one.
      (error) => setState({ phase: 'error', code: error?.code }),
    );
  }, [attempt]);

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
  if (state.phase === 'loading' || (!state.data && state.fromCache)) {
    return <p className="cr-message" role="status">Waiting for AI credits data...</p>;
  }
  if (!state.data) {
    return (
      <p className="cr-message" role="status">
        No AI credits data yet. This page fills in as soon as Grok Bot publishes its first update.
      </p>
    );
  }
  return <Dashboard data={state.data} fromCache={state.fromCache} />;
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
