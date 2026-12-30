// База в памяти, применяющая настоящие правила database.rules.json (симулятор targaryen).
import { readFileSync } from 'node:fs';
import targaryen from 'targaryen';
import type { Db } from '../client/src/net/db';

export function memoryServer(pin: string) {
  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
  let data: any = targaryen.database(rules, { config: { pin } });
  const watchers = new Set<{ uid: string; path: string; last?: string; cb: (v: any) => void }>();
  const onDrop = new Map<string, Set<string>>();
  const as = (uid: string) => data.as({ uid, provider: 'anonymous' });
  const clone = (v: any) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  function read(uid: string, path: string) {
    if (!as(uid).read('/' + path).allowed) throw new Error(`нет доступа на чтение: ${path}`);
    return clone(data.snapshot('/' + path).val());
  }
  function fire(w: { uid: string; path: string; last?: string; cb: (v: any) => void }) {
    let v: any = null;
    try { v = read(w.uid, w.path); } catch { /* как в Firebase: доступ пропал */ }
    const s = JSON.stringify(v);
    if (s !== w.last) { w.last = s; setTimeout(() => watchers.has(w) && w.cb(v), 0); }
  }
  function write(uid: string, path: string, value: unknown) {
    const r = as(uid).write('/' + path, value === undefined ? null : value, undefined, Date.now());
    if (!r.allowed) throw new Error(`нет доступа на запись: ${path}`);
    data = r.newDatabase;
    watchers.forEach(fire);
  }
  return {
    read, write,
    watch(uid: string, path: string, cb: (v: any) => void) {
      const w = { uid, path, cb };
      watchers.add(w); fire(w);
      return () => { watchers.delete(w); };
    },
    onDisconnect(uid: string, path: string) { if (!onDrop.has(uid)) onDrop.set(uid, new Set()); onDrop.get(uid)!.add(path); },
    drop(uid: string) {
      watchers.forEach((w) => w.uid === uid && watchers.delete(w));
      onDrop.get(uid)?.forEach((p) => write(uid, p, null));
      onDrop.delete(uid);
    },
  };
}

export function memoryDb(server: ReturnType<typeof memoryServer>, uid: string): Db {
  return {
    uid,
    get: async (p) => server.read(uid, p),
    set: async (p, v) => server.write(uid, p, v),
    watch: (p, cb) => server.watch(uid, p, cb),
    removeOnDisconnect: (p) => server.onDisconnect(uid, p),
    onConnection: (cb) => cb(true),
    now: () => Date.now(),
    TIMESTAMP: { '.sv': 'timestamp' },
  };
}
