// The only person who can open /credits. This gate is UX; the real protection is
// the aiCredits rule in firestore.rules, so keep the two in sync.
export const CREDITS_VIEWER_EMAIL = 'andrew.theiss@gmail.com';

export const canViewCredits = (email) =>
  typeof email === 'string' && email.toLowerCase() === CREDITS_VIEWER_EMAIL;
