// Checks firestore.rules against a local Firestore emulator. Needs no npm packages.
// It only talks to the emulator, never to the live project.
//
//   npx firebase-tools emulators:start --only firestore --project demo-rules
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/testFirestoreRules.mjs [rules file]
import { readFileSync } from 'node:fs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) throw new Error('Set FIRESTORE_EMULATOR_HOST (e.g. 127.0.0.1:8080).');
const project = 'demo-rules';
const documents = `projects/${project}/databases/(default)/documents`;
const api = `http://${host}/v1/${documents}`;
const rulesFile = process.argv[2] || new URL('../firestore.rules', import.meta.url);

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
// The emulator accepts unsigned tokens.
const tokenFor = (uid, email, verified = true) => {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${project}`,
    aud: project,
    sub: uid,
    user_id: uid,
    iat: now,
    exp: now + 3600,
    email,
    email_verified: verified,
    firebase: { sign_in_provider: 'password', identities: {} },
  })}.`;
};

const users = {
  'signed out': null,
  andrew: tokenFor('andrew', 'andrew.theiss@gmail.com'),
  finance: tokenFor('finance', 'cnufable7@gmail.com'),
  bot: tokenFor('bot', 'theiss@mail.grokbot.com'),
  'unverified bot': tokenFor('bot2', 'theiss@mail.grokbot.com', false),
  stranger: tokenFor('stranger', 'stranger@example.com'),
};

const request = async (token, method, url, body) => {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (response.ok) return true;
  if (response.status === 403) return false;
  // A missing document that the caller may read answers 404.
  if (response.status === 404 && method === 'GET') return true;
  throw new Error(`${method} ${url}: ${response.status} ${text}`);
};

const encode = (fields) => ({
  fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])),
});
const get = (who, path) => request(users[who], 'GET', `${api}/${path}`);
const patch = (who, path, fields = { x: '1' }) =>
  request(users[who], 'PATCH', `${api}/${path}`, encode(fields));
const remove = (who, path) => request(users[who], 'DELETE', `${api}/${path}`);
const list = (who, collectionId, { field, value, orderBy } = {}) =>
  request(users[who], 'POST', `${api}:runQuery`, {
    structuredQuery: {
      from: [{ collectionId }],
      ...(field && {
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
      }),
      ...(orderBy && { orderBy: [{ field: { fieldPath: orderBy }, direction: 'DESCENDING' }] }),
      limit: 10,
    },
  });

let failures = 0;
const check = async (label, action, expected) => {
  const allowed = await action;
  const ok = allowed === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${allowed ? 'allowed' : 'denied'}`);
};

const putRules = await fetch(`http://${host}/emulator/v1/projects/${project}:securityRules`, {
  method: 'PUT',
  body: JSON.stringify({
    rules: { files: [{ name: 'firestore.rules', content: readFileSync(rulesFile, 'utf8') }] },
  }),
});
if (!putRules.ok) throw new Error(`Rules do not compile: ${await putRules.text()}`);
await fetch(`http://${host}/emulator/v1/${documents}`, { method: 'DELETE' });

// "owner" bypasses rules in the emulator; use it for seed data.
const seed = (path, fields) => request('owner', 'PATCH', `${api}/${path}`, encode(fields));
await seed('aiCredits/latest', { summary: 'seed' });
await seed('equityProfiles/andrew', { uid: 'andrew' });
await seed('weddingTodos/shared', { updatedBy: 'andrew' });
await seed('lightcycleLeaderboard/a', { elapsedMs: '1' });
await seed('usageEntries/a', { uid: 'andrew', occurredAt: '1' });
await seed('sounds/a', { ownerId: 'andrew' });
await seed('gameObjects/a', { ownerId: 'andrew' });
await seed('gameBindings/andrew', { ownerId: 'andrew' });
for (const name of ['meditations', 'meditationMonthlyTotals', 'meditationCounters']) {
  await seed(`${name}/a`, { x: '1' });
}
await seed('somethingNew/a', { x: '1' });

for (const who of Object.keys(users)) {
  const isAndrew = who === 'andrew';
  await check(`${who} reads aiCredits`, get(who, 'aiCredits/latest'), isAndrew);
  await check(`${who} lists aiCredits`, list(who, 'aiCredits'), isAndrew);
  await check(`${who} creates aiCredits`, patch(who, `aiCredits/${who.replace(' ', '-')}`), who === 'bot');
  await check(`${who} overwrites aiCredits`, patch(who, 'aiCredits/latest'), who === 'bot');
  await check(`${who} deletes aiCredits`, remove(who, 'aiCredits/latest'), who === 'bot');
  await seed('aiCredits/latest', { summary: 'seed' });

  const isFinance = isAndrew || who === 'finance';
  await check(`${who} reads equityProfiles`, get(who, 'equityProfiles/andrew'), isFinance);
  await check(`${who} writes equityProfiles`, patch(who, 'equityProfiles/andrew'), isFinance);
  await check(`${who} reads weddingTodos`, get(who, 'weddingTodos/shared'), isAndrew);
  await check(`${who} writes weddingTodos`, patch(who, 'weddingTodos/shared'), isAndrew);

  for (const name of ['meditations', 'meditationMonthlyTotals', 'meditationCounters']) {
    await check(`${who} lists ${name}`, list(who, name), true);
    await check(`${who} writes ${name}`, patch(who, `${name}/a`), isAndrew);
  }

  await check(`${who} lists lightcycleLeaderboard`, list(who, 'lightcycleLeaderboard', { orderBy: 'elapsedMs' }), true);
  await check(`${who} writes lightcycleLeaderboard`, patch(who, 'lightcycleLeaderboard/a'), false);

  // The same filtered queries the app sends, for Andrew's data.
  await check(
    `${who} queries Andrew's usageEntries`,
    list(who, 'usageEntries', { field: 'uid', value: 'andrew', orderBy: 'occurredAt' }),
    isAndrew,
  );
  for (const name of ['sounds', 'gameObjects']) {
    await check(`${who} queries Andrew's ${name}`, list(who, name, { field: 'ownerId', value: 'andrew' }), isAndrew);
  }
  await check(`${who} reads Andrew's gameBindings`, get(who, 'gameBindings/andrew'), isAndrew);
  for (const name of ['usageEntries', 'sounds', 'gameObjects']) {
    await check(`${who} lists all ${name}`, list(who, name), false);
    await check(`${who} writes ${name}`, patch(who, `${name}/a`), false);
  }
  await check(`${who} writes gameBindings`, patch(who, 'gameBindings/andrew'), false);

  await check(`${who} reads an unlisted collection`, get(who, 'somethingNew/a'), false);
  await check(`${who} writes an unlisted collection`, patch(who, 'somethingNew/a'), false);
}
await check('stranger reads their own missing gameBindings', get('stranger', 'gameBindings/stranger'), true);
await check(
  'stranger queries their own (empty) usageEntries',
  list('stranger', 'usageEntries', { field: 'uid', value: 'stranger', orderBy: 'occurredAt' }),
  true,
);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exitCode = failures ? 1 : 0;
