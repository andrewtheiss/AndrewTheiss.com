// Defensive reader for the aiCredits/latest document (see CREDITS_SCHEMA.md).
// normalizeCredits() never throws: missing or malformed fields become null, ''
// or 'unknown', and unknown extra fields are ignored.

export const SCHEMA_VERSION = 1;
export const DEFAULT_STALE_HOURS = 24;
export const OTHER_CATEGORY = 'other';

export const STATUSES = ['ok', 'warning', 'exhausted', 'disabled', 'unknown'];
export const CADENCES = ['daily', 'weekly', 'monthly', 'rolling', 'none'];

export const DEFAULT_CATEGORIES = [
  { id: 'personal', label: 'Personal' },
  { id: 'school', label: 'School / HW' },
  { id: 'promo', label: 'Promos & Free Tiers' },
  { id: 'local', label: 'Local GPU / LM Studio' },
];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const toObject = (v) => (isObject(v) ? v : {});
const toArray = (v) => (Array.isArray(v) ? v : []);

const toText = (v) => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
};

const toNumber = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

const toEnum = (v, allowed, fallback) => {
  const text = toText(v).toLowerCase();
  return allowed.includes(text) ? text : fallback;
};

/** ISO string, Firestore Timestamp, Date or epoch ms -> epoch ms, or null. */
export const toMillis = (v) => {
  let ms = null;
  if (typeof v === 'string' && v.trim() !== '') {
    const text = v.trim();
    // A date-time without an offset is documented as UTC; JS would read it as local.
    const hasTimeButNoZone = /T\d{2}:\d{2}/.test(text) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(text);
    ms = Date.parse(hasTimeButNoZone ? `${text}Z` : text);
  } else if (typeof v === 'number') {
    ms = v;
  } else if (v instanceof Date) {
    ms = v.getTime();
  } else if (isObject(v) && typeof v.seconds === 'number') {
    ms = v.seconds * 1000 + Math.floor((toNumber(v.nanoseconds) || 0) / 1e6);
  }
  // 8.64e15 is the largest time a JS Date (and so Intl) can represent.
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null;
};

const toHttpUrl = (v) => {
  try {
    const url = new URL(toText(v));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch (err) {
    return null;
  }
};

const normalizeUsage = (raw) => {
  const usage = toObject(raw);
  const limit = toNumber(usage.limit);
  let used = toNumber(usage.used);
  let remaining = toNumber(usage.remaining);
  if (remaining === null && used !== null && limit !== null) remaining = Math.max(0, limit - used);
  if (used === null && remaining !== null && limit !== null) used = Math.max(0, limit - remaining);

  let usedPercent = toNumber(usage.usedPercent);
  if (usedPercent === null && used !== null && limit !== null && limit > 0) {
    usedPercent = (used / limit) * 100;
  }
  return {
    unlimited: usage.unlimited === true,
    usedPercent: usedPercent === null ? null : Math.max(0, usedPercent),
    used,
    limit,
    remaining,
    unit: toText(usage.unit),
    display: toText(usage.display),
    live: typeof usage.live === 'boolean' ? usage.live : null,
  };
};

const normalizeAlert = (raw) => {
  const message = toText(isObject(raw) ? raw.message : raw);
  return message || null;
};

const normalizeAccount = (raw, index, categoryIds) => {
  const reset = toObject(raw.reset);
  const category = toText(raw.category).toLowerCase();
  const id = toText(raw.id);
  return {
    key: `${id}#${index}`, // unique even if two accounts share an id
    provider: toText(raw.provider) || id || 'Unnamed provider',
    account: toText(raw.account),
    category: categoryIds.has(category) ? category : OTHER_CATEGORY,
    categoryLabel:
      categoryIds.get(categoryIds.has(category) ? category : OTHER_CATEGORY) || 'Other',
    plan: toText(raw.plan),
    status: toEnum(raw.status, STATUSES, 'unknown'),
    usage: normalizeUsage(raw.usage),
    cadence: toEnum(reset.cadence, CADENCES, null),
    nextResetAt: toMillis(reset.nextResetAt),
    cycleStartAt: toMillis(raw.cycleStartAt ?? reset.cycleStartAt),
    expiresAt: toMillis(raw.expiresAt),
    models: toArray(raw.models).map(toText).filter(Boolean),
    notes: toText(raw.notes),
    alerts: toArray(raw.alerts).map(normalizeAlert).filter(Boolean),
    sourceUrl: toHttpUrl(raw.sourceUrl),
    checkedAt: toMillis(raw.checkedAt),
  };
};

// Built-in categories first, then any the document adds. The document may rename both.
const normalizeCategories = (raw) => {
  const labels = new Map(DEFAULT_CATEGORIES.map(({ id, label }) => [id, label]));
  toArray(raw).filter(isObject).forEach((category) => {
    const id = toText(category.id).toLowerCase();
    if (!id || id === 'all' || id === OTHER_CATEGORY) return;
    labels.set(id, toText(category.label) || labels.get(id) || id);
  });
  return labels;
};

export const normalizeCredits = (raw) => {
  const data = toObject(raw);
  const labels = normalizeCategories(data.categories);
  const rawAccounts = toArray(data.accounts);
  const accounts = rawAccounts
    .filter(isObject)
    .map((account, index) => normalizeAccount(account, index, labels));

  const categories = Array.from(labels, ([id, label]) => ({ id, label }));
  if (accounts.some((account) => account.category === OTHER_CATEGORY)) {
    categories.push({ id: OTHER_CATEGORY, label: 'Other' });
  }

  const staleAfterHours = toNumber(data.staleAfterHours);
  const schemaVersion = toNumber(data.schemaVersion);
  return {
    newerSchema: schemaVersion !== null && schemaVersion > SCHEMA_VERSION,
    schemaVersion,
    updatedAt: toMillis(data.updatedAt),
    updatedBy: toText(data.updatedBy),
    staleAfterHours:
      staleAfterHours !== null && staleAfterHours > 0 ? staleAfterHours : DEFAULT_STALE_HOURS,
    overallStatus: toEnum(data.overallStatus, STATUSES, 'unknown'),
    summary: toText(data.summary),
    categories,
    accounts,
    accountsMalformed: !Array.isArray(data.accounts),
    skippedAccounts: rawAccounts.length - accounts.length,
  };
};
