import { doc, onSnapshot } from 'firebase/firestore';
import { firestore } from './firebaseClient';

// One document holds the whole dashboard; Grok Bot overwrites it (CREDITS_SCHEMA.md).
const creditsRef = () => doc(firestore, 'aiCredits', 'latest');

/**
 * Live-subscribe to the AI credits document. Returns the unsubscribe function.
 * cb(data | null, { fromCache }): null means no document. `fromCache` is true
 * while the value comes from the offline cache and the server has not confirmed it.
 */
export const subscribeAiCredits = (cb, onError) =>
  onSnapshot(
    creditsRef(),
    // Without this, a cached value that the server confirms unchanged would never
    // fire again and would look offline forever.
    { includeMetadataChanges: true },
    (snap) => cb(snap.exists() ? snap.data() : null, { fromCache: snap.metadata.fromCache }),
    (err) => onError && onError(err),
  );
