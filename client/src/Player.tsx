import { useEffect, useState } from 'react';
import type { PlayerState } from '../../shared/types';
import { Confetti, SHAPES, Snow, send, socket, store, useLive, useTimeLeft } from './common';

export function Player() {
  const [code, setCode] = useState(new URLSearchParams(location.search).get('room') ?? '');
  const [name, setName] = useState(store.get('name'));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ q: number; option: number } | null>(null);
  const tokenKey = `token:${code}`;
  const { state: s, setState, online } = useLive<PlayerState>(() => {
    const token = code.length === 4 ? store.get(tokenKey) : '';
    if (token) void send('player:resume', { code }).then((r) => {
      if (!r.ok && ['Сессия не найдена', 'Комната не найдена'].includes(r.error!)) { store.set(tokenKey, ''); setState(null); setError(r.error!); }
    });
  }, '');
  const left = useTimeLeft(s);
  const sec = Math.ceil(left / 1000);

  useEffect(() => {
    const out = (msg: string) => () => { store.set(tokenKey, ''); setState(null); setError(msg); };
    const kicked = out('Ведущий удалил вас из игры'), closed = out('Комната закрыта');
    socket.on('kicked', kicked); socket.on('closed', closed);
    return () => { socket.off('kicked', kicked); socket.off('closed', closed); };
  }, [tokenKey, setState]);
  useEffect(() => setSent(null), [s?.qIndex, s?.phase]);

  async function join(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    const r = await send('player:join', { code, name });
    setBusy(false);
    if (!r.ok) return setError(r.error!);
    store.set(tokenKey, String(r.token)); store.set('name', name);
    history.replaceState(null, '', `?room=${code}`);
  }

  async function answer(option: number) {
    if (!s || sent || s.myAnswer !== null) return;
    setSent({ q: s.qIndex, option }); setError('');
    navigator.vibrate?.(40);
    const r = await send('player:answer', { qIndex: s.qIndex, option });
    if (!r.ok) { setError(r.error!); if (r.error !== 'Ответ уже принят') setSent(null); }
  }

  if (!s) return (
    <main className="phone center">
      <Snow count={35} />
      <h1 className="title">Новогодняя викторина</h1>
      <form className="card" onSubmit={join}>
        <input inputMode="numeric" maxLength={4} placeholder="Код комнаты" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <input maxLength={16} placeholder="Ваше имя" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        <button className="btn gold" disabled={busy || !online || code.length !== 4 || !name.trim()}>Играть!</button>
        {error && <p className="error">{error}</p>}
        {!online && <p className="error">Подключаемся к серверу…</p>}
      </form>
    </main>
  );

  const chosen = s.myAnswer ?? sent?.option ?? null;
  const q = s.question;
  let body;
  if (s.phase === 'lobby') body = <Wait icon={s.me.emoji} title="Вы в игре!" text="Смотрите на телевизор. Скоро начнём." />;
  else if (s.phase === 'intro') body = <Wait icon="⏳" title={`Вопрос ${s.qIndex + 1} из ${s.total}`} text="Приготовьтесь!" />;
  else if (s.phase === 'question' && q) body = (
    <>
      <div className="bar"><i style={{ width: `${(100 * left) / (s.durationMs || 1)}%` }} /></div>
      <h2>{q.text}</h2>
      <div className="answers">
        {q.options.map((o, i) => (
          <button key={i} className={`opt c${i} ${chosen === null ? '' : chosen === i ? 'chosen' : 'dim'}`} disabled={chosen !== null || s.paused || !online || sec === 0} onClick={() => answer(i)}>
            <i>{SHAPES[i]}</i><span>{o}</span>
          </button>
        ))}
      </div>
      <p className="status">{chosen !== null ? '✅ Ответ принят. Ждём остальных…' : s.paused ? '⏸ Пауза' : `Осталось ${sec} с`}</p>
    </>
  );
  else if (s.phase === 'reveal' && q) {
    const ok = s.myAnswer === q.correct;
    body = <Wait tone={ok ? 'good' : 'bad'} icon={ok ? '🎉' : s.myAnswer === null ? '⌛' : '❄️'} title={ok ? `Верно! +${s.me.gained}` : s.myAnswer === null ? 'Не успели' : 'Мимо'} text={`Правильный ответ: ${q.options[q.correct!]}`} />;
  } else if (s.phase === 'scores') body = <Wait icon={s.me.emoji} title={`${s.me.rank} место`} text="Ждём следующий вопрос" />;
  else body = <><Confetti /><Wait icon={['🥇', '🥈', '🥉'][s.me.rank - 1] ?? '🎄'} title={`${s.me.rank} место из ${s.playerCount}`} text={s.me.rank === 1 ? 'Вы победили! С Новым годом!' : 'С Новым годом!'} /></>;

  return (
    <main className="phone">
      <header><span>{s.me.emoji} {s.me.name}</span><b>{s.me.score} очк.</b></header>
      {!online && <div className="toast">Связь потеряна, переподключаемся…</div>}
      {body}
      {error && <p className="error">{error}</p>}
    </main>
  );
}

function Wait({ icon, title, text, tone = '' }: { icon: string; title: string; text: string; tone?: string }) {
  return <div className={`wait pop ${tone}`}><div className="icon">{icon}</div><h2>{title}</h2><p>{text}</p></div>;
}
