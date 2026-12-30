import { useCallback, useEffect, useState } from 'react';
import { CATEGORIES, type HostState, type Question, type QuizSet } from '../../shared/types';
import { BASE_URL, client, send, socket, store, useLive, useTimeLeft } from './common';

interface Library { questions: Question[]; sets: QuizSet[] }
const PHASES = { lobby: 'Ожидание игроков', intro: 'Подготовка', question: 'Идёт вопрос', reveal: 'Показан ответ', scores: 'Таблица очков', final: 'Финал' };

export function Host() {
  const [key, setKey] = useState(store.get('hostKey'));
  const [lib, setLib] = useState<Library | null>(null);
  const [error, setError] = useState('');
  const [code, setCode] = useState(store.get('hostRoom'));
  const [tab, setTab] = useState<'game' | 'editor' | 'results'>('game');

  const api = client.api;
  const reload = useCallback(() => api('/library').then((l) => { setLib(l); setError(''); }), [api]);
  useEffect(() => { if (key) client.hostLogin(key).then(reload).catch((e) => setError(e.message)); }, [key, reload]);

  const open = (c: string) => { store.set('hostRoom', c); setCode(c); };

  if (!lib) return (
    <main className="host center">
      <h1>Панель ведущего</h1>
      <form className="card" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('key') as string; store.set('hostKey', v.trim()); setKey(v.trim()); }}>
        <p>Введите пароль, который вы задали в настройках базы.</p>
        <input name="key" placeholder="Пароль ведущего" autoComplete="off" />
        <button className="btn gold">Войти</button>
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );

  return (
    <main className="host">
      <nav className="tabs">
        <button className={tab === 'game' ? 'on' : ''} onClick={() => setTab('game')}>Игра</button>
        <button className={tab === 'editor' ? 'on' : ''} onClick={() => setTab('editor')}>Вопросы</button>
        <button className={tab === 'results' ? 'on' : ''} onClick={() => setTab('results')}>Итоги</button>
      </nav>
      {tab === 'editor' ? <Editor lib={lib} api={api} reload={reload} />
        : tab === 'results' ? <Results />
        : code ? <Control key={code} code={code} leave={() => open('')} />
        : <Setup lib={lib} open={open} />}
    </main>
  );
}

function Results() {
  const [list, setList] = useState<Awaited<ReturnType<typeof client.results>> | null>(null);
  useEffect(() => { void client.results().then(setList); }, []);
  if (!list) return <p>Загружаем…</p>;
  if (!list.length) return <p>Завершённых игр пока нет.</p>;
  return <>{list.map((g) => <section key={g.at} className="card"><h3>{new Date(g.at).toLocaleString('ru')} · комната {g.room}</h3>{(g.players ?? []).map((p, i) => <div key={i} className="player-row"><span>{p.rank}. {p.name}</span><b>{p.score}</b></div>)}</section>)}</>;
}

function Setup({ lib, open }: { lib: Library; open: (c: string) => void }) {
  const [tv, setTv] = useState(new URLSearchParams(location.search).get('tv') ?? store.get('hostTv'));
  const cats = [...new Set(lib.questions.map((q) => q.category))];
  const [source, setSource] = useState('random');
  const [chosenCats, setCats] = useState<string[]>(cats);
  const [picked, setPicked] = useState<number[]>([]);
  const [count, setCount] = useState(15);
  const [time, setTime] = useState(20);
  const [auto, setAuto] = useState(true);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<{ code: string; phase: keyof typeof PHASES; players: number }[]>([]);
  useEffect(() => {
    const load = () => void send('host:rooms').then((r) => r.ok && setRooms(r.rooms as any));
    load(); socket.on('connect', load);
    return () => { socket.off('connect', load); };
  }, []);

  const pool = lib.questions.filter((q) => chosenCats.includes(q.category));
  const toggle = <T,>(list: T[], v: T) => list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  function ids(): number[] {
    if (source === 'manual') return picked;
    if (source.startsWith('set:')) return lib.sets.find((s) => `set:${s.id}` === source)?.questionIds ?? [];
    return pool.map((q) => [Math.random(), q.id]).sort((a, b) => a[0] - b[0]).slice(0, count).map((x) => x[1]);
  }

  async function create() {
    store.set('hostTv', tv);
    const r = await send('host:create', { tv, questionIds: ids(), timeLimit: time, auto });
    if (r.ok) open(String(r.code)); else setError(r.error!);
  }

  return (
    <>
      {rooms.length > 0 && <section className="card"><h3>Открытые комнаты</h3>{rooms.map((r) => <button key={r.code} className="row" onClick={() => open(r.code)}>Комната {r.code} · {PHASES[r.phase]} · игроков: {r.players}</button>)}</section>}
      <section className="card">
        <h3>Новая игра</h3>
        <label>Номер телевизора (показан на его экране)
          <input inputMode="numeric" maxLength={4} value={tv} onChange={(e) => setTv(e.target.value.replace(/\D/g, ''))} />
        </label>
        <small>Ссылка для телевизора: {BASE_URL.replace(/^https?:\/\//, '')}tv</small>
        <label>Откуда взять вопросы
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="random">Случайные из категорий</option>
            <option value="manual">Выбрать вручную</option>
            {lib.sets.map((s) => <option key={s.id} value={`set:${s.id}`}>Набор «{s.name}» ({s.questionIds.length})</option>)}
          </select>
        </label>
        {source === 'random' && <>
          {cats.map((c) => <label key={c} className="check"><input type="checkbox" checked={chosenCats.includes(c)} onChange={() => setCats(toggle(chosenCats, c))} />{c}</label>)}
          <label>Количество вопросов: <b>{Math.min(count, pool.length)}</b>
            <input type="range" min={1} max={Math.max(1, pool.length)} value={Math.min(count, pool.length)} onChange={(e) => setCount(+e.target.value)} />
          </label>
        </>}
        {source === 'manual' && <div className="picker">
          <p>Выбрано: {picked.length}. Порядок в игре — порядок выбора.</p>
          {cats.map((c) => <details key={c}><summary>{c}</summary>{lib.questions.filter((q) => q.category === c).map((q) => <label key={q.id} className="check"><input type="checkbox" checked={picked.includes(q.id)} onChange={() => setPicked(toggle(picked, q.id))} />{q.text}</label>)}</details>)}
        </div>}
        <label>Время на вопрос
          <div className="seg">{[10, 15, 20, 30].map((t) => <button key={t} type="button" className={time === t ? 'on' : ''} onClick={() => setTime(t)}>{t} с</button>)}</div>
        </label>
        <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Автопереход к следующему вопросу</label>
        <button className="btn gold" disabled={tv.length !== 4} onClick={create}>Создать комнату</button>
        {error && <p className="error">{error}</p>}
      </section>
    </>
  );
}

function Control({ code, leave }: { code: string; leave: () => void }) {
  const [error, setError] = useState('');
  const { state: s, online } = useLive<HostState>(() => {
    void send('host:attach', { code }).then((r) => { if (r.error === 'Комната не найдена') leave(); else setError(r.ok ? '' : r.error!); });
  }, code);
  const sec = Math.ceil(useTimeLeft(s) / 1000);
  const cmd = (c: string, extra: object = {}, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    void send('host:cmd', { code, cmd: c, ...extra }).then((r) => { setError(r.ok ? '' : r.error!); if (r.ok && c === 'close') leave(); });
  };
  if (!s) return <p>{error || 'Подключаемся…'}</p>;
  const running = !['lobby', 'final'].includes(s.phase);
  const nextLabel = { intro: 'Показать вопрос', question: 'Закрыть приём ответов', reveal: 'Таблица очков', scores: s.qIndex + 1 >= s.total ? 'К пьедесталу' : 'Следующий вопрос', lobby: '', final: '' }[s.phase];

  return (
    <>
      {!online && <div className="toast">Нет связи с сервером…</div>}
      <section className="card">
        <h3>Комната {code}</h3>
        <p>{PHASES[s.phase]}{s.qIndex >= 0 && ` · вопрос ${s.qIndex + 1} из ${s.total}`}{s.remainingMs > 0 && ` · ${sec} с`}{s.paused && ' · пауза'}</p>
        {s.phase === 'lobby' && <button className="btn gold" disabled={s.playerCount < 2} onClick={() => cmd('start')}>▶ Начать игру</button>}
        {running && <>
          <button className="btn gold" onClick={() => cmd('next')}>{nextLabel} ⏭</button>
          <div className="grid2">
            <button className="btn" onClick={() => cmd(s.paused ? 'resume' : 'pause')}>{s.paused ? '▶ Продолжить' : '⏸ Пауза'}</button>
            <button className="btn" disabled={!['intro', 'question'].includes(s.phase)} onClick={() => cmd('skip')}>Пропустить вопрос</button>
            <button className="btn" disabled={s.phase !== 'question'} onClick={() => cmd('addTime', { seconds: 10 })}>+10 секунд</button>
            <button className="btn" disabled={s.phase !== 'question'} onClick={() => cmd('addTime', { seconds: -5 })}>−5 секунд</button>
            <button className="btn" onClick={() => cmd('reset', {}, 'Остановить игру и обнулить очки?')}>⏹ Остановить</button>
            <button className="btn" onClick={() => cmd('finish', {}, 'Завершить игру и показать победителей?')}>🏁 Завершить</button>
          </div>
        </>}
        {s.phase === 'final' && <button className="btn gold" onClick={() => cmd('reset')}>Сыграть эти вопросы ещё раз</button>}
        <button className="btn ghost" onClick={leave}>← К созданию игры</button>
        <button className="btn danger" onClick={() => cmd('close', {}, 'Закрыть комнату? Игроки отключатся.')}>Закрыть комнату</button>
        {error && <p className="error">{error}</p>}
      </section>
      {s.question && running && <section className="card">
        <h3>{s.question.text}</h3>
        {s.question.options.map((o, i) => <p key={i} className={i === s.question!.correct ? 'right-answer' : ''}>{i === s.question!.correct ? '✔' : '•'} {o}</p>)}
        <small>Не показывайте этот экран игрокам.</small>
      </section>}
      <section className="card">
        <h3>Игроки: {s.playerCount}{running && ` · ответили: ${s.answeredCount}`}</h3>
        {s.players.map((p) => (
          <div key={p.id} className="player-row">
            <span>{p.connected ? '🟢' : '🔴'} {p.emoji} {p.name}{p.answered && s.phase === 'question' ? ' ✓' : ''}</span>
            <b>{p.score}</b>
            <button aria-label={`Удалить ${p.name}`} onClick={() => cmd('kick', { playerId: p.id }, `Удалить игрока ${p.name}?`)}>✕</button>
          </div>
        ))}
        {!s.playerCount && <p>Пока никого нет.</p>}
      </section>
    </>
  );
}

function Editor({ lib, api, reload }: { lib: Library; api: (p: string, m?: string, b?: unknown) => Promise<any>; reload: () => Promise<void> }) {
  const empty = { id: 0, category: CATEGORIES[0] as string, text: '', options: ['', '', '', ''], correct: 0 };
  const [form, setForm] = useState<Question>(empty);
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [setName, setSetName] = useState('');
  const [msg, setMsg] = useState('');
  const cats = [...new Set([...CATEGORIES, ...lib.questions.map((q) => q.category)])];
  const run = (p: Promise<unknown>, ok: string) => p.then(reload).then(() => setMsg(ok)).catch((e) => setMsg(e.message));

  function exportJson() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(lib.questions.map(({ id, ...q }) => q), null, 2)], { type: 'application/json' }));
    a.download = 'questions.json'; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <form className="card" onSubmit={(e) => { e.preventDefault(); void run(api('/questions', 'POST', form).then(() => setForm({ ...empty, category: form.category })), 'Вопрос сохранён'); }}>
        <h3>{form.id ? 'Изменить вопрос' : 'Новый вопрос'}</h3>
        <input list="cats" placeholder="Категория (можно свою)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
        <datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        <textarea placeholder="Текст вопроса" maxLength={240} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
        {form.options.map((o, i) => (
          <div key={i} className="opt-edit">
            <input type="radio" name="correct" aria-label={`Правильный вариант ${i + 1}`} checked={form.correct === i} onChange={() => setForm({ ...form, correct: i })} />
            <input placeholder={`Вариант ${i + 1}`} maxLength={90} value={o} onChange={(e) => setForm({ ...form, options: form.options.map((x, j) => j === i ? e.target.value : x) })} />
          </div>
        ))}
        <small>Кружком отметьте правильный ответ.</small>
        <button className="btn gold">Сохранить</button>
        {form.id > 0 && <button type="button" className="btn ghost" onClick={() => setForm(empty)}>Отмена</button>}
        {msg && <p>{msg}</p>}
      </form>
      <section className="card">
        <h3>Наборы викторин</h3>
        {lib.sets.map((s) => <div key={s.id} className="player-row"><span>{s.name}</span><b>{s.questionIds.length}</b><button aria-label="Удалить набор" onClick={() => confirm(`Удалить набор «${s.name}»?`) && run(api(`/sets/${s.id}`, 'DELETE'), 'Набор удалён')}>✕</button></div>)}
        <p>Отметьте вопросы ниже (выбрано: {picked.length}) и назовите набор.</p>
        <input placeholder="Название набора" value={setName} onChange={(e) => setSetName(e.target.value)} />
        <button className="btn" disabled={!setName.trim() || !picked.length} onClick={() => run(api('/sets', 'POST', { name: setName, questionIds: picked }).then(() => { setPicked([]); setSetName(''); }), 'Набор сохранён')}>Сохранить набор</button>
      </section>
      <section className="card">
        <h3>Все вопросы: {lib.questions.length}</h3>
        <div className="grid2">
          <button className="btn" onClick={exportJson}>Скачать JSON</button>
          <label className="btn">Загрузить JSON
            <input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f.text().then((t) => api('/questions', 'POST', JSON.parse(t))), 'Вопросы загружены'); }} />
          </label>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">Все категории</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        {lib.questions.filter((q) => !filter || q.category === filter).map((q) => (
          <div key={q.id} className="q-item">
            <input type="checkbox" aria-label="В набор" checked={picked.includes(q.id)} onChange={() => setPicked(picked.includes(q.id) ? picked.filter((x) => x !== q.id) : [...picked, q.id])} />
            <div><p>{q.text}</p><small>✔ {q.options[q.correct]}</small></div>
            <button aria-label="Изменить" onClick={() => { setForm(q); scrollTo({ top: 0, behavior: 'smooth' }); }}>✎</button>
            <button aria-label="Удалить" onClick={() => confirm('Удалить вопрос?') && run(api(`/questions/${q.id}`, 'DELETE'), 'Вопрос удалён')}>✕</button>
          </div>
        ))}
      </section>
    </>
  );
}
