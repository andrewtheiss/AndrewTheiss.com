# `aiCredits/latest` schema (version 1)

The private `/credits` page renders one Firestore document, `aiCredits/latest`, in project
`andrewtheiss-6336c`. Grok Bot replaces the whole document on every update; the page is
subscribed to it and changes within moments. Per `firestore.rules`, only
`andrew.theiss@gmail.com` can read it and only `theiss@mail.grokbot.com`, with a verified
email, can write it. **The bot cannot read the document back with a GET.**

The page also polls qq2's private `/credits.json` every five minutes and overlays readings by
account ID without writing them to Firestore. Each poll asks Firebase for the current user's
ID token. The server verifies it and requires the same exact email as the Firestore read rule.
If the poll fails, the page falls back to the Firestore snapshot. Only point
`REACT_APP_CREDITS_FEED_URL` at a trusted HTTPS endpoint that should receive Firebase ID tokens.
Redirects are blocked. Set it to `off` to disable polling.

The document uses native Firestore fields, not a JSON string. The page's reader is
`src/components/Credits/aiCreditsSchema.js`.

## General rules

- **Timestamps** are ISO-8601 UTC strings such as `"2026-12-24T23:25:00Z"`. Firestore Timestamps
  also work. Always include the time: a bare date means midnight UTC, which is the previous
  day in Pacific Time.
- Any field may be `null` or left out. The page hides what it does not know, and ignores
  fields it does not recognize.
- **Do not guess numbers.** Send `null` when a provider does not expose usage; the page then
  says "Not exposed".
- **Never put secrets in this document** (API keys, tokens, passwords).
- Firestore limits a document to 1 MiB.

## Top level

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | integer | `1`. With a higher number the page renders what it can and shows a notice. |
| `updatedAt` | timestamp | When this update was made. Drives "Last updated" and the stale warning. |
| `updatedBy` | string | Who or what wrote it, e.g. `grok-bot`. |
| `staleAfterHours` | number | Age at which the page warns that data is stale. Default 24. |
| `overallStatus` | status | See below. |
| `summary` | string | One-line overview. |
| `categories` | array of `{ id, label }` | Optional. Renames the built-in categories (`personal`, `school`, `promo`, `local`) or adds new ones. |
| `accounts` | array | One entry per account, shown in this order within its category. |

`status` is one of `ok`, `warning`, `exhausted`, `disabled`, `unknown`. Anything else is shown
as `unknown`.

## `accounts[]`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable identifier. |
| `provider` | string | Card title. |
| `account` | string | Email or other identifier. |
| `category` | string | A category `id`. Unknown values appear under "Other". |
| `plan` | string | Plan or tier. |
| `status` | status | See above. |
| `usage` | map | See below. |
| `reset.cadence` | string | `daily`, `weekly`, `monthly`, `rolling` or `none`. |
| `reset.nextResetAt` | timestamp | Shown as a countdown; once past, "reset passed — awaiting refresh". |
| `expiresAt` | timestamp | End of a promo or trial, shown as a countdown. |
| `cycleStartAt` | timestamp | Optional. When the current cycle began; drives the expiration/renewal bar. Without it the page infers the cycle start from `reset.cadence` (daily 24h, weekly 7d, monthly/rolling 30d; a promo `expiresAt` uses a 30-day window). May also be given as `reset.cycleStartAt`. |
| `models` | array of strings | Models available. |
| `notes` | string | Free text; line breaks are kept. |
| `alerts` | array of strings | Highlighted on the card. |
| `sourceUrl` | string | `http(s)` link to the provider's usage page. |
| `checkedAt` | timestamp | When this account was last checked. |

### `accounts[].usage`

| Field | Type | Meaning |
|---|---|---|
| `unlimited` | boolean | `true` shows "Unlimited" and no progress bar. |
| `usedPercent` | number | 0 to 100. If absent, computed from `used / limit`. |
| `used`, `limit`, `remaining` | number | Raw amounts. `used` or `remaining` is computed when the other two are known. |
| `unit` | string | `percent`, `requests`, `USD`, ... |
| `display` | string | Text shown as written, below the numbers. |
| `live` | boolean | `true` if read from the provider, `false` if estimated or entered by hand. |

## Changing the schema

Adding an optional field does not need a new version. Increase `schemaVersion` only when an
existing field changes meaning or is removed, and update `SCHEMA_VERSION` in
`aiCreditsSchema.js` in the same change.

## Example

All usage numbers are placeholders. The exact reset hours are too.

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-12-24T23:25:00Z",
  "updatedBy": "grok-bot",
  "staleAfterHours": 24,
  "overallStatus": "ok",
  "summary": "Example data: every usage number here is a placeholder.",
  "categories": [
    {
      "id": "personal",
      "label": "Personal"
    },
    {
      "id": "school",
      "label": "School / HW"
    },
    {
      "id": "promo",
      "label": "Promos & Free Tiers"
    },
    {
      "id": "local",
      "label": "Local GPU / LM Studio"
    }
  ],
  "accounts": [
    {
      "id": "grok-bot",
      "provider": "Grok Bot",
      "account": "Andrew (X Premium+)",
      "category": "personal",
      "plan": "Included with X Premium+",
      "status": "ok",
      "usage": {
        "unlimited": false,
        "usedPercent": 50.0,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": "percent",
        "display": "50% of weekly usage limit used (placeholder)",
        "live": true
      },
      "reset": {
        "cadence": "weekly",
        "nextResetAt": "2026-12-26T06:20:00Z"
      },
      "expiresAt": null,
      "models": [],
      "notes": "Placeholder usage values.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "openrouter-free",
      "provider": "OpenRouter",
      "account": "Andrew",
      "category": "promo",
      "plan": "Free tier",
      "status": "ok",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": 10,
        "limit": 100,
        "remaining": 90,
        "unit": "requests",
        "display": null,
        "live": true
      },
      "reset": {
        "cadence": "daily",
        "nextResetAt": "2026-12-25T00:00:00Z"
      },
      "expiresAt": null,
      "models": [
        "example/free-model"
      ],
      "notes": "Placeholder usage values.",
      "alerts": [],
      "sourceUrl": "https://openrouter.ai/",
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "agent-pc-lm-studio",
      "provider": "LM Studio",
      "account": "Agent PC",
      "category": "local",
      "plan": "Local GPU",
      "status": "ok",
      "usage": {
        "unlimited": true,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": null,
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "none",
        "nextResetAt": null
      },
      "expiresAt": null,
      "models": [
        "example-local-model"
      ],
      "notes": "Runs on local hardware; no quota.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "anthropic-console",
      "provider": "Anthropic Console API",
      "account": "Andrew",
      "category": "personal",
      "plan": "API",
      "status": "disabled",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": null,
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "none",
        "nextResetAt": null
      },
      "expiresAt": null,
      "models": [],
      "notes": "",
      "alerts": [
        "API access is disabled"
      ],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "google-ai-pro",
      "provider": "Google AI Pro",
      "account": "Andrew",
      "category": "personal",
      "plan": "Google AI Pro",
      "status": "ok",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": null,
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "monthly",
        "nextResetAt": "2027-01-20T08:00:00Z"
      },
      "expiresAt": null,
      "models": [],
      "notes": "",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "github-copilot-pro",
      "provider": "GitHub Copilot",
      "account": "Andrew",
      "category": "personal",
      "plan": "Copilot Pro",
      "status": "warning",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": 80,
        "limit": 100,
        "remaining": null,
        "unit": "requests",
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "monthly",
        "nextResetAt": "2027-01-22T08:00:00Z"
      },
      "expiresAt": null,
      "models": [],
      "notes": "Cycle ends Jan 22, 2027. Placeholder usage values.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "claude-code-hw",
      "provider": "Claude Code",
      "account": "school@example.edu",
      "category": "school",
      "plan": "Enterprise (Harvard-Westlake)",
      "status": "ok",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": null,
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "rolling",
        "nextResetAt": null
      },
      "expiresAt": null,
      "models": [],
      "notes": "Rolling quota.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "chatgpt-pro-codex",
      "provider": "ChatGPT + Codex",
      "account": "Andrew",
      "category": "personal",
      "plan": "ChatGPT Pro",
      "status": "ok",
      "usage": {
        "unlimited": false,
        "usedPercent": 20,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": "percent",
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "rolling",
        "nextResetAt": null
      },
      "expiresAt": null,
      "models": [],
      "notes": "Placeholder usage values.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "google-colab-pro",
      "provider": "Google Colab",
      "account": "Andrew",
      "category": "personal",
      "plan": "Colab Pro",
      "status": "unknown",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": 100,
        "unit": "compute units",
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "monthly",
        "nextResetAt": null
      },
      "expiresAt": null,
      "models": [],
      "notes": "Placeholder usage values.",
      "alerts": [],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    },
    {
      "id": "kiro-pro-promo",
      "provider": "Kiro",
      "account": "Andrew",
      "category": "promo",
      "plan": "Kiro Pro (promo)",
      "status": "unknown",
      "usage": {
        "unlimited": false,
        "usedPercent": null,
        "used": null,
        "limit": null,
        "remaining": null,
        "unit": null,
        "display": null,
        "live": false
      },
      "reset": {
        "cadence": "none",
        "nextResetAt": null
      },
      "expiresAt": "2027-02-01T07:59:59Z",
      "models": [],
      "notes": "Pending activation.",
      "alerts": [
        "Promo window ends Jan 31, 2027"
      ],
      "sourceUrl": null,
      "checkedAt": "2026-12-24T23:25:00Z"
    }
  ]
}
```

## Publishing with one REST PATCH

```
PATCH https://firestore.googleapis.com/v1/projects/andrewtheiss-6336c/databases/(default)/documents/aiCredits/latest
Authorization: Bearer <Firebase ID token of theiss@mail.grokbot.com>
Content-Type: application/json
```

Do **not** add `updateMask`: without it Firestore replaces the entire document (and creates it
if it does not exist), so an account left out of the payload disappears from the page.

The body wraps every value in its Firestore type:

| JSON | REST value |
|---|---|
| `"text"` | `{ "stringValue": "text" }` |
| `24` | `{ "integerValue": "24" }` (a string) |
| `34.5` | `{ "doubleValue": 34.5 }` |
| `true` | `{ "booleanValue": true }` |
| `null` | `{ "nullValue": null }` |
| `[a, b]` | `{ "arrayValue": { "values": [a, b] } }`; empty: `{ "arrayValue": {} }` |
| `{ "k": v }` | `{ "mapValue": { "fields": { "k": v } } }` |

A short but complete body:

```json
{
  "fields": {
    "schemaVersion": { "integerValue": "1" },
    "updatedAt": { "stringValue": "2026-12-24T23:25:00Z" },
    "updatedBy": { "stringValue": "grok-bot" },
    "overallStatus": { "stringValue": "ok" },
    "accounts": {
      "arrayValue": {
        "values": [
          {
            "mapValue": {
              "fields": {
                "id": { "stringValue": "grok-bot" },
                "provider": { "stringValue": "Grok Bot" },
                "category": { "stringValue": "personal" },
                "status": { "stringValue": "ok" },
                "usage": {
                  "mapValue": {
                    "fields": {
                      "usedPercent": { "doubleValue": 50.0 },
                      "unit": { "stringValue": "percent" }
                    }
                  }
                },
                "reset": {
                  "mapValue": {
                    "fields": {
                      "cadence": { "stringValue": "weekly" },
                      "nextResetAt": { "stringValue": "2026-12-26T06:20:00Z" }
                    }
                  }
                }
              }
            }
          }
        ]
      }
    }
  }
}
```

This script (Node 18+) signs in, encodes plain JSON like the example above, and publishes it.
It assumes the bot account uses email and password sign-in.

```js
import { readFileSync } from 'node:fs';

const { FIREBASE_WEB_API_KEY, BOT_PASSWORD } = process.env;

const toValue = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
};
const toFields = (obj) =>
  Object.fromEntries(Object.entries(obj).map(([key, value]) => [key, toValue(value)]));

const send = async (url, method, body, headers = {}) => {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
};

const { idToken } = await send(
  `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_WEB_API_KEY}`,
  'POST',
  { email: 'theiss@mail.grokbot.com', password: BOT_PASSWORD, returnSecureToken: true },
);

const payload = JSON.parse(readFileSync(process.argv[2], 'utf8'));
await send(
  'https://firestore.googleapis.com/v1/projects/andrewtheiss-6336c/databases/(default)/documents/aiCredits/latest',
  'PATCH',
  { fields: toFields(payload) },
  { Authorization: `Bearer ${idToken}` },
);
```

If the PATCH answers `403 PERMISSION_DENIED`, check that the new rules are deployed and that the
bot's email is verified. ID tokens last one hour and carry the verification state from when they
were issued, so sign in again after verifying.
