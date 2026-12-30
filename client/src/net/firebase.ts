import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getDatabase, get, onDisconnect, onValue, ref, serverTimestamp, set } from 'firebase/database';
import type { Db } from './db';

export async function firebaseDb(config: object): Promise<Db> {
  const app = initializeApp(config);
  const { user } = await signInAnonymously(getAuth(app));
  const db = getDatabase(app);
  let offset = 0;
  onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() ?? 0; });
  return {
    uid: user.uid,
    get: async (p) => (await get(ref(db, p))).val(),
    set: (p, v) => set(ref(db, p), v),
    watch: (p, cb) => onValue(ref(db, p), (s) => cb(s.val()), () => cb(null)),
    removeOnDisconnect: (p) => { void onDisconnect(ref(db, p)).remove(); },
    onConnection: (cb) => { onValue(ref(db, '.info/connected'), (s) => cb(!!s.val())); },
    now: () => Date.now() + offset,
    TIMESTAMP: serverTimestamp(),
  };
}
