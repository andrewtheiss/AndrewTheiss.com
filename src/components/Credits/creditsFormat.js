// Display helpers for the credits page. Times are epoch ms (see toMillis).

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const PT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export const formatPacific = (ms) => `${PT_FORMAT.format(ms)} PT`;

/** 1d 7h 12m; seconds only appear in the last hour. Expects ms > 0. */
export const formatCountdown = (ms) => {
  if (ms < HOUR) {
    const seconds = Math.ceil(ms / 1000);
    const m = Math.floor(seconds / 60);
    return m > 0 ? `${m}m ${seconds % 60}s` : `${seconds}s`;
  }
  const minutes = Math.floor(ms / MINUTE);
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  return d > 0 ? `${d}d ${h}h ${minutes % 60}m` : `${h}h ${minutes % 60}m`;
};

const NUMBER_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const PERCENT_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export const formatPercent = (value) => `${PERCENT_FORMAT.format(value)}%`;

export const formatAmount = (value, unit) => {
  if (unit === 'percent') return formatPercent(value);
  const number = NUMBER_FORMAT.format(value);
  return unit ? `${number} ${unit}` : number;
};
