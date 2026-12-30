// Клиент игры без сервера. «Движком» (таймер, очки) служит телевизор:
// он читает ответы из базы и публикует состояние. Ведущий шлёт ему команды.
import { CATEGORIES, type Ack, type HostState, type PlayerState, type PublicPlayer, type Question, type QuizSet, type ScreenState } from '../../../shared/types';
import { GameError, MAX_PLAYERS, Room, type RoomData } from '../../../shared/game';
import { SEED } from '../../../shared/questions';
import type { Db } from './db';

type Listener = (value?: any) => void;
type Slots = Record<string, { uid: string; name: string }>;
const code4 = () => String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
const parse = <T>(s: unknown, fallback: T): T => (typeof s === 'string' ? (JSON.parse(s) as T) : fallback);

export function createClient(ready: Promise<Db>, baseUrl: string) {
  let db!: Db;
  const listeners = new Map<string, Set<Listener>>();
  const emit = (event: string, value?: unknown) => listeners.get(event)?.forEach((l) => l(value));
  const bus = {
    connected: false,
    on(e: string, l: Listener) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e)!.add(l); },
    off(e: string, l: Listener) { listeners.get(e)?.delete(l); },
    connect() {},
  };
  const boot = ready.then((d) => {
    db = d;
    d.onConnection((online) => {
      if (online === bus.connected) return;
      bus.connected = online;
      emit(online ? 'connect' : 'disconnect');
    });
    return d;
  });

  let stops: (() => void)[] = [];
  let engine: ReturnType<typeof makeEngine> | null = null;
  let session = '';
  const detach = () => { stops.forEach((s) => s()); stops = []; engine?.room.dispose(); engine = null; session = ''; };
  const watch = (path: string, cb: (v: any) => void) => stops.push(db.watch(path, cb));

  // ---------- телевизор ----------
  function makeEngine(code: string, data: RoomData, joinUrl: string, qr: string) {
    const base = `rooms/${code}`;
    let slots: Slots = {};
    let presence: Record<string, true> = {};
    let answersStop: (() => void) | null = null;
    let answersKey = '';
    let saved = data.phase === 'final';
    let queued = false;
    const room: Room = new Room(data, () => publish());
    const qKey = () => `g${room.data.game}q${room.data.qIndex}`;

    function screenState(): ScreenState {
      const players = room.ranking();
      return { role: 'screen', ...room.base(), players, answeredCount: players.filter((p) => p.answered).length, question: room.questionView(), distribution: room.distribution(), joinUrl, qr };
    }
    function connections() {
      room.connections = new Map(room.data.players.map((p) => [p.id, presence[p.token] ? 1 : 0]));
    }
    function publish() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (engine?.room !== room) return;
        const d = room.data;
        const state = screenState();
        const { joinUrl: _j, qr: _q, role: _r, ...view } = state;
        void db.set(`${base}/pub`, { phase: d.phase, paused: d.paused, qKey: qKey(), endsAt: db.now() + room.remaining(), view: JSON.stringify(view) });
        void db.set(`${base}/secret/state`, JSON.stringify({ ...d, remainingMs: room.remaining() }));
        emit('state', state);
        listenAnswers();
        if (d.phase === 'final' && !saved) {
          saved = true;
          void db.set(`results/${db.now()}_${code}`, { room: code, at: db.TIMESTAMP, players: state.players.map((p) => ({ name: p.name, score: p.score, rank: p.rank })) });
        }
        if (d.phase !== 'final') saved = false;
      });
    }
    function listenAnswers() {
      if (room.data.phase !== 'question' || answersKey === qKey()) return;
      answersKey = qKey();
      answersStop?.();
      const index = room.data.qIndex;
      let endsBase = 0;
      answersStop = db.watch(`${base}/answers/${answersKey}`, (all: Record<string, { option: number; at: number }> | null) => {
        let changed = false;
        endsBase = db.now() + room.remaining();
        for (const [slot, a] of Object.entries(all ?? {})) {
          const p = room.data.players.find((x) => x.id === slot);
          if (!p || p.answer !== null) continue;
          // скорость считаем по отметке времени сервера, а не по моменту доставки
          try { room.answer(slot, index, a.option, Math.max(1, Math.min(endsBase - a.at, room.data.durationMs))); changed = true; } catch (e) { if (!(e instanceof GameError)) throw e; }
        }
        if (changed) publish();
      });
      stops.push(() => answersStop?.());
    }
    function run(cmd: string, arg: any) {
      switch (cmd) {
        case 'start': room.start(); break;
        case 'next': room.next(); break;
        case 'skip': room.skip(); break;
        case 'pause': room.pause(); break;
        case 'resume': room.resume(); break;
        case 'addTime': room.addTime(Number(arg.seconds) || 0); break;
        case 'finish': room.finish(); break;
        case 'reset': room.reset(); break;
        case 'kick': {
          const p = room.data.players.find((x) => x.id === arg.playerId);
          if (!p) return;
          void db.set(`${base}/banned/${p.token}`, true);
          void db.set(`${base}/slots/${p.id}`, null);
          room.kick(p.id);
          break;
        }
        default: throw new GameError('Неизвестная команда');
      }
      publish();
    }
    function start() {
      watch(`${base}/slots`, (v) => { slots = v ?? {}; room.sync(slots); connections(); publish(); });
      watch(`${base}/presence`, (v) => { presence = v ?? {}; connections(); room.checkAllAnswered(); publish(); });
      watch(`${base}/cmd`, (all: Record<string, any> | null) => {
        for (const [id, c] of Object.entries(all ?? {})) {
          if (c.result !== undefined || done.has(id)) continue;
          done.add(id);
          let result = '';
          try { run(c.cmd, c); } catch (e) { result = e instanceof GameError ? e.message : 'Ошибка на телевизоре'; }
          void db.set(`${base}/cmd/${id}/result`, result);
        }
      });
      publish();
    }
    const done = new Set<string>();
    return { code, room, run, start, publish, screenState };
  }

  /** телевизор получает постоянный номер, по которому ведущий отправляет на него игры */
  async function tvRegister(saved: string, onRoom: (room: string) => void): Promise<string> {
    await boot;
    let tv = saved;
    for (let i = 0; i < 20; i++) {
      tv ||= code4();
      const cur = await db.get(`tv/${tv}`);
      if (!cur) await db.set(`tv/${tv}`, { uid: db.uid });
      if (!cur || cur.uid === db.uid) break;
      tv = '';
    }
    db.watch(`tv/${tv}/room`, (r) => onRoom(r ? String(r) : ''));
    return tv;
  }

  async function screenAttach(code: string, qrFor: (url: string) => Promise<string>) {
    // после обрыва связи движок продолжает работать, а не перезагружается из базы
    if (engine?.code === code) return engine.publish();
    const meta = await db.get(`rooms/${code}/meta`);
    if (!meta) throw new GameError('Комната не найдена');
    if (meta.tv !== db.uid) throw new GameError('Эта комната открыта на другом телевизоре');
    const secret = await db.get(`rooms/${code}/secret`);
    const joinUrl = `${baseUrl}play/?room=${code}`;
    const qr = await qrFor(joinUrl);
    let data: RoomData;
    if (secret.state) data = JSON.parse(secret.state);
    else {
      const c = JSON.parse(secret.config);
      data = Room.create(code, c.questions, c.timeLimit, c.auto, () => {}).data;
    }
    detach();
    session = `screen:${code}`;
    engine = makeEngine(code, data, joinUrl, qr);
    engine.start();
  }

  // ---------- игрок ----------
  async function playerAttach(code: string) {
    const base = `rooms/${code}`;
    const slots: Slots = (await db.get(`${base}/slots`)) ?? {};
    const slot = Object.keys(slots).find((k) => slots[k].uid === db.uid);
    if (!slot) throw new GameError('Сессия не найдена');
    detach();
    session = `player:${code}`;
    let pub: any, mySlots: Slots = slots, answer: { option: number } | null = null, answerStop: (() => void) | null = null, answerKey = '';
    const push = () => {
      if (!pub) return;
      const view = JSON.parse(pub.view);
      const players = view.players as PublicPlayer[];
      const me = players.find((p) => p.id === slot && p.name === mySlots[slot]?.name)
        ?? { id: slot, name: mySlots[slot]?.name ?? '', emoji: '🎄', score: 0, gained: 0, connected: true, answered: false, rank: players.length + 1 };
      const { players: _p, answeredCount: _a, distribution: _d, ...rest } = view;
      const state: PlayerState = { ...rest, role: 'player', me, myAnswer: answer?.option ?? null, paused: pub.paused, remainingMs: Math.max(0, Math.min(view.remainingMs, pub.endsAt - db.now())) };
      if (pub.paused) state.remainingMs = view.remainingMs;
      emit('state', state);
    };
    const present = () => { db.removeOnDisconnect(`${base}/presence/${db.uid}`); void db.set(`${base}/presence/${db.uid}`, true); };
    present();
    stops.push(() => { answerStop?.(); });
    watch(`${base}/pub`, (v) => {
      if (!v) { detach(); emit('closed'); return; }
      pub = v;
      if (v.qKey !== answerKey) {
        answerKey = v.qKey; answer = null; answerStop?.();
        answerStop = db.watch(`${base}/answers/${v.qKey}/${slot}`, (a) => { answer = a; push(); });
      }
      push();
    });
    watch(`${base}/slots`, (v: Slots | null) => {
      mySlots = v ?? {};
      if (mySlots[slot]?.uid === db.uid) return push();
      void db.get(`${base}/banned/${db.uid}`).then((b) => { detach(); emit(b ? 'kicked' : 'closed'); });
    });
    // после обрыва связи отметку «на связи» нужно поставить заново
    const again = () => present();
    bus.on('connect', again);
    stops.push(() => bus.off('connect', again));
  }

  async function playerJoin(code: string, rawName: string) {
    const name = rawName.replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!name) throw new GameError('Введите имя');
    const base = `rooms/${code}`;
    const pub = await db.get(`${base}/pub`);
    if (!pub) throw new GameError('Комната не найдена. Проверьте, открыт ли экран на телевизоре');
    if (await db.get(`${base}/banned/${db.uid}`)) throw new GameError('Ведущий удалил вас из этой игры');
    const slots: Slots = (await db.get(`${base}/slots`)) ?? {};
    if (Object.values(slots).some((s) => s.uid === db.uid)) return playerAttach(code);
    const presence = (await db.get(`${base}/presence`)) ?? {};
    const same = Object.keys(slots).find((k) => slots[k].name.toLowerCase() === name.toLowerCase());
    if (same) {
      if (presence[slots[same].uid]) throw new GameError('Это имя уже занято');
      await db.set(`${base}/slots/${same}`, { uid: db.uid, name: slots[same].name });
      return playerAttach(code);
    }
    if (pub.phase === 'final') throw new GameError('Игра уже закончилась');
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (slots[`s${i}`]) continue;
      // место могли занять одновременно с нами — правила базы не дадут перезаписать
      try { await db.set(`${base}/slots/s${i}`, { uid: db.uid, name }); return playerAttach(code); } catch { /* следующее место */ }
    }
    throw new GameError(`Комната заполнена: максимум ${MAX_PLAYERS} игроков`);
  }

  async function playerAnswer(qIndex: number, option: number) {
    const code = session.split(':')[1];
    const pub = await db.get(`rooms/${code}/pub`);
    const slots: Slots = (await db.get(`rooms/${code}/slots`)) ?? {};
    const slot = Object.keys(slots).find((k) => slots[k].uid === db.uid);
    if (!slot || !pub) throw new GameError('Вы не в игре');
    if (pub.phase !== 'question' || !pub.qKey.endsWith(`q${qIndex}`)) throw new GameError('Приём ответов закрыт');
    if (pub.paused) throw new GameError('Игра на паузе');
    const path = `rooms/${code}/answers/${pub.qKey}/${slot}`;
    if (await db.get(path)) throw new GameError('Ответ уже принят');
    try { await db.set(path, { option, at: db.TIMESTAMP }); } catch { throw new GameError('Время вышло'); }
  }

  // ---------- ведущий ----------
  async function hostLogin(pin: string) {
    await boot;
    try { await db.set(`admins/${db.uid}`, pin); } catch { throw new GameError('Неверный пароль ведущего'); }
  }

  /** редактор вопросов: тот же интерфейс, что раньше был у HTTP API */
  async function api(path: string, method = 'GET', body?: any): Promise<any> {
    await boot;
    if (path === '/library') {
      let lib = (await db.get('library')) ?? {};
      if (!lib.seeded) {
        const questions: Record<string, Question> = lib.questions ?? {};
        let id = 1;
        SEED.forEach(([cat, rows]) => rows.forEach(([text, right, ...wrong]) => { questions[`q${id}`] = { id, category: CATEGORIES[cat], text, options: [right, ...wrong], correct: 0 }; id++; }));
        lib = { ...lib, questions, seeded: true };
        await db.set('library', lib);
      }
      // база может вернуть список как объект с номерами — приводим обратно к массиву
      const questions = (Object.values(lib.questions ?? {}) as Question[]).map((q) => ({ ...q, options: Object.values(q.options) as string[] }));
      const sets = (Object.values(lib.sets ?? {}) as QuizSet[]).map((x) => ({ ...x, questionIds: Object.values(x.questionIds) as number[] }));
      return { questions: questions.sort((a, b) => a.id - b.id), sets };
    }
    const [, kind, id] = path.split('/');
    if (method === 'DELETE') return db.set(`library/${kind}/${kind === 'sets' ? 's' : 'q'}${id}`, null);
    if (kind === 'sets') {
      const sets = Object.values((await db.get('library/sets')) ?? {}) as QuizSet[];
      const sid = sets.find((s) => s.name === body.name.trim())?.id ?? db.now();
      return db.set(`library/sets/s${sid}`, { id: sid, name: body.name.trim().slice(0, 60), questionIds: body.questionIds });
    }
    const list = (Array.isArray(body) ? body : [body]).map((q: any, i: number) => {
      const text = String(q?.text ?? '').trim().slice(0, 240);
      const options = Array.isArray(q?.options) ? q.options.map((o: unknown) => String(o ?? '').trim().slice(0, 90)) : [];
      const correct = Number(q?.correct);
      if (!text || options.length !== 4 || options.some((o: string) => !o) || ![0, 1, 2, 3].includes(correct)) throw new GameError('Заполните вопрос, 4 варианта и отметьте правильный');
      const qid = (!Array.isArray(body) && Number(q.id)) || db.now() * 100 + i;
      return { id: qid, category: String(q.category ?? '').trim().slice(0, 60) || CATEGORIES[5], text, options, correct };
    });
    for (const q of list) await db.set(`library/questions/q${q.id}`, q);
  }

  async function results(): Promise<{ at: number; room: string; players: { name: string; score: number; rank: number }[] }[]> {
    await boot;
    return (Object.values((await db.get('results')) ?? {}) as any[]).map((g) => ({ ...g, players: Object.values(g.players ?? {}) })).sort((a, b) => b.at - a.at).slice(0, 20);
  }

  async function hostCreate(p: any) {
    const tv = await db.get(`tv/${p.tv}`);
    if (!tv) throw new GameError('Телевизор с таким номером не найден');
    const all = new Map(((await api('/library')).questions as Question[]).map((q) => [q.id, q]));
    const questions = (p.questionIds as number[]).map((i) => all.get(i)).filter(Boolean) as Question[];
    Room.create('0', questions, p.timeLimit, p.auto, () => {}); // проверка параметров
    let code = code4();
    while (await db.get(`rooms/${code}/meta`)) code = code4();
    await db.set(`rooms/${code}`, { meta: { tv: tv.uid, tvCode: p.tv, created: db.TIMESTAMP }, secret: { config: JSON.stringify({ questions, timeLimit: p.timeLimit, auto: p.auto }) } });
    await db.set(`tv/${p.tv}/room`, code);
    return { code };
  }

  async function hostRooms() {
    const rooms = (await db.get('rooms')) ?? {};
    const old = db.now() - 36 * 3600_000;
    const list = [];
    for (const [code, r] of Object.entries<any>(rooms)) {
      if (r.meta?.created < old) { await db.set(`rooms/${code}`, null); continue; }
      list.push({ code, phase: r.pub?.phase ?? 'lobby', players: Object.keys(r.slots ?? {}).length });
    }
    return { rooms: list };
  }

  async function hostAttach(code: string) {
    const base = `rooms/${code}`;
    if (!(await db.get(`${base}/meta`))) throw new GameError('Комната не найдена');
    detach();
    session = `host:${code}`;
    let pub: any, slots: Slots = {}, presence: Record<string, true> = {}, data: RoomData | null = null, questions: Question[] = [];
    const push = () => {
      const view = pub ? JSON.parse(pub.view) : null;
      const players: PublicPlayer[] = view?.players ?? Object.entries(slots).map(([id, s]) => ({ id, name: s.name, emoji: '🎄', score: 0, gained: 0, connected: !!presence[s.uid], answered: false, rank: 1 }));
      const list = data?.questions ?? questions;
      const q = data ? data.questions[data.qIndex] : undefined;
      const state: HostState = {
        role: 'host', code, phase: view?.phase ?? 'lobby', qIndex: view?.qIndex ?? -1, total: list.length, timeLimit: view?.timeLimit ?? 20,
        paused: pub?.paused ?? false, durationMs: view?.durationMs ?? 0, auto: view?.auto ?? true, playerCount: players.length,
        remainingMs: pub ? (pub.paused ? view.remainingMs : Math.max(0, pub.endsAt - db.now())) : 0,
        players, answeredCount: players.filter((p) => p.answered).length,
        question: q && { category: q.category, text: q.text, options: q.options, correct: q.correct },
        questions: list.map((x) => ({ text: x.text, category: x.category })),
      };
      emit('state', state);
    };
    watch(`${base}/secret`, (v) => { data = parse<RoomData | null>(v?.state, null); questions = parse<{ questions: Question[] }>(v?.config, { questions: [] }).questions; push(); });
    watch(`${base}/pub`, (v) => { pub = v; push(); });
    watch(`${base}/slots`, (v) => { slots = v ?? {}; push(); });
    watch(`${base}/presence`, (v) => { presence = v ?? {}; push(); });
  }

  async function hostCmd(p: any) {
    if (p.cmd === 'close') {
      const meta = await db.get(`rooms/${p.code}/meta`);
      detach();
      if (meta && (await db.get(`tv/${meta.tvCode}/room`)) === p.code) await db.set(`tv/${meta.tvCode}/room`, null);
      await db.set(`rooms/${p.code}`, null);
      return;
    }
    // кнопка на самом телевизоре выполняется сразу
    if (engine?.code === p.code) return engine!.run(p.cmd, p);
    const id = `c${db.now()}${code4()}`;
    const path = `rooms/${p.code}/cmd/${id}`;
    const result = new Promise<string>((resolve) => {
      let stop = () => {};
      const timer = setTimeout(() => { stop(); resolve('Телевизор не отвечает. Проверьте, что на нём открыт сайт'); }, 6000);
      stop = db.watch(`${path}/result`, (v) => { if (typeof v === 'string') { clearTimeout(timer); stop(); resolve(v); } });
    });
    await db.set(path, { cmd: p.cmd, playerId: p.playerId ?? null, seconds: p.seconds ?? null });
    const error = await result;
    await db.set(path, null);
    if (error) throw new GameError(error);
  }

  async function send(event: string, p: any = {}): Promise<Ack> {
    try {
      await boot;
      let extra: object | void = undefined;
      if (event === 'host:create') extra = await hostCreate(p);
      else if (event === 'host:rooms') extra = await hostRooms();
      else if (event === 'host:attach') await hostAttach(p.code);
      else if (event === 'host:cmd') await hostCmd(p);
      else if (event === 'screen:attach') await screenAttach(p.code, p.qr);
      else if (event === 'player:join') { await playerJoin(p.code, p.name); extra = { token: '1' }; }
      else if (event === 'player:resume') { if (session !== `player:${p.code}`) { if (!(await db.get(`rooms/${p.code}/pub`))) throw new GameError('Комната не найдена'); await playerAttach(p.code); } }
      else if (event === 'player:answer') await playerAnswer(p.qIndex, p.option);
      return { ok: true, ...(extra ?? {}) };
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      return { ok: false, error: e instanceof GameError ? e.message : 'Нет связи с базой. Проверьте интернет' };
    }
  }

  return { bus, boot, send, api, hostLogin, tvRegister, results, detach };
}
