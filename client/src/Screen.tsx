import { useEffect, useRef, useState } from 'react';
import type { PublicPlayer, ScreenState } from '../../shared/types';
import QRCode from 'qrcode';
import { BASE_URL, Confetti, Garland, SHAPES, Snow, Tree, client, send, socket, store, useLive, useTimeLeft } from './common';
import { sound } from './sound';

export function Screen() {
  const [code, setCode] = useState('');
  const [tv, setTv] = useState('');
  const [pairQr, setPairQr] = useState('');
  const makeQr = (url: string) => QRCode.toDataURL(url, { width: 640, margin: 1 });
  const [error, setError] = useState('');
  const { state: s, setState, online } = useLive<ScreenState>(code ? () => {
    void send('screen:attach', { code, qr: makeQr }).then((r) => setError(r.ok ? '' : r.error!));
  } : null, code);
  const left = useTimeLeft(s);
  const sec = Math.ceil(left / 1000);
  const [soundOn, setSoundOn] = useState(false);
  const [music, setMusic] = useState(true);

  useEffect(() => {
    void client.tvRegister(store.get('tvCode'), (room) => {
      setCode(room);
      if (!room) { client.detach(); setState(null); setError(''); }
    }).then((n) => { store.set('tvCode', n); setTv(n); void makeQr(`${BASE_URL}host/?tv=${n}`).then(setPairQr); })
      .catch(() => setError('Не удалось подключиться к базе'));
  }, [setState]);

  useEffect(() => {
    const closed = () => { setState(null); setError('Комната закрыта ведущим'); };
    socket.on('closed', closed);
    return () => { socket.off('closed', closed); };
  }, [setState]);

  useEffect(() => {
    sound.setMusic(soundOn && music);
    // во время вопроса музыка тише, чтобы не мешала думать
    sound.setMusicVolume(s?.phase === 'question' ? 0.35 : s?.phase === 'reveal' ? 0.2 : 1);
  }, [soundOn, music, s?.phase]);
  useEffect(() => {
    if (!soundOn || !s) return;
    const fx = ({ intro: 'start', reveal: 'reveal', scores: 'scores', final: 'final' } as const)[s.phase as 'intro'];
    if (fx) sound.play(fx);
  }, [s?.phase]);
  const count = useRef(0);
  useEffect(() => { if (soundOn && s && s.playerCount > count.current) sound.play('join'); count.current = s?.playerCount ?? 0; }, [s?.playerCount]);
  useEffect(() => { if (soundOn && s?.phase === 'question' && !s.paused && sec <= 5 && sec > 0) sound.play('tick'); }, [sec]);

  const cmd = (c: string) => void send('host:cmd', { code, cmd: c }).then((r) => setError(r.ok ? '' : r.error!));
  const enableSound = () => { if (sound.enable()) setSoundOn(true); };

  let body;
  if (!s) body = (
    <div className="center">
      <h1 className="title">Новогодняя<br />викторина</h1>
      {tv && !code ? <div className="qr-card">
        <p>Ведущий, наведите камеру телефона</p>
        {pairQr && <img src={pairQr} alt="QR-код для ведущего" />}
        <p>Номер телевизора: <b>{tv}</b></p>
      </div> : <p className="big">{error || 'Подключаемся…'}</p>}
    </div>
  );
  else if (s.phase === 'lobby') body = (
    <div className="lobby">
      <h1 className="title">Новогодняя викторина</h1>
      <div className="lobby-grid">
        <div className="qr-card">
          <img src={s.qr} alt="QR-код для подключения" />
          <p>Наведите камеру телефона</p>
          <code>{s.joinUrl.replace(/^https?:\/\//, '')}</code>
        </div>
        <div>
          <p className="room">Код комнаты <b>{s.code}</b></p>
          <p className="big">Игроков: <b>{s.playerCount}</b> из 20</p>
          <div className="chips">{s.players.map((p) => <span key={p.id} className={`chip ${p.connected ? '' : 'off'}`}>{p.emoji} {p.name}</span>)}</div>
          <button className="btn gold huge" disabled={s.playerCount < 2} onClick={() => { enableSound(); cmd('start'); }}>{s.playerCount < 2 ? 'Ждём хотя бы двоих' : 'Начать игру'}</button>
        </div>
      </div>
    </div>
  );
  else if (s.phase === 'intro') body = (
    <div className="center pop" key={s.qIndex}>
      <p className="big">{s.qIndex + 1} из {s.total}</p>
      <h1 className="title">Приготовьтесь!</h1>
      <div className="count">{sec || 1}</div>
    </div>
  );
  else if (s.question) {
    const q = s.question, revealed = s.phase === 'reveal';
    body = (
      <div className="question">
        <header>
          <span className="pill">Вопрос {s.qIndex + 1}/{s.total} · {q.category}</span>
          <span className="pill">Ответили: {s.answeredCount}/{s.playerCount}</span>
        </header>
        <div className="q-row">
          {!revealed && <div className={`timer ${sec <= 5 ? 'hot' : ''}`} style={{ ['--p' as string]: left / (s.durationMs || 1) }}><span>{sec}</span></div>}
          <h2>{q.text}</h2>
        </div>
        <div className="options">
          {q.options.map((o, i) => (
            <div key={i} className={`opt c${i} ${revealed ? (i === q.correct ? 'right' : 'dim') : ''}`}>
              <i>{SHAPES[i]}</i><span>{o}</span>
              {revealed && <b>{i === q.correct ? '✔ ' : ''}{s.distribution?.[i]}</b>}
            </div>
          ))}
        </div>
      </div>
    );
  } else if (s.phase === 'scores') body = <Table players={s.players} title={`Таблица после вопроса ${s.qIndex + 1}`} />;
  else body = <Podium players={s.players} />;

  return (
    <main className="screen">
      <Snow /><Garland />
      {s?.phase === 'lobby' && <><Tree className="left" /><Tree className="right" /></>}
      {body}
      {s?.paused && <div className="overlay">⏸ Пауза</div>}
      {!online && <div className="toast">Нет связи с сервером, переподключаемся…</div>}
      {s && error && <div className="toast">{error}</div>}
      <nav className="tools">
        {!soundOn ? <button onClick={enableSound}>🔇 Включить звук</button> : <>
          <button onClick={() => setMusic(!music)}>{music ? '🎵 Музыка: вкл' : '🎵 Музыка: выкл'}</button>
          <button onClick={() => setSoundOn(false)}>🔊 Выключить звук</button>
        </>}
        <button onClick={() => document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.()}>⛶ Во весь экран</button>
        {s && !['lobby', 'final'].includes(s.phase) && <>
          <button onClick={() => cmd(s.paused ? 'resume' : 'pause')}>{s.paused ? '▶ Продолжить' : '⏸ Пауза'}</button>
          <button onClick={() => cmd('next')}>Дальше ⏭</button>
        </>}
      </nav>
    </main>
  );
}

function Table({ players, title }: { players: PublicPlayer[]; title: string }) {
  return (
    <div className="board">
      <h2>{title}</h2>
      <ol className={players.length > 10 ? 'two' : ''} style={{ gridTemplateRows: `repeat(${players.length > 10 ? Math.ceil(players.length / 2) : players.length}, auto)` }}>
        {players.map((p, i) => (
          <li key={p.id} style={{ animationDelay: `${i * 0.06}s` }}>
            <em>{p.rank}</em><span>{p.emoji} {p.name}</span>
            <small>{p.gained ? `+${p.gained}` : ''}</small><b>{p.score}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Podium({ players }: { players: PublicPlayer[] }) {
  const [all, setAll] = useState(false);
  const top = players.slice(0, 3);
  const winners = players.filter((p) => p.rank === 1);
  return (
    <div className="final">
      <Confetti />
      <h1 className="title">{winners.length > 1 ? 'Ничья! Победили ' : 'Победитель: '}{winners.map((w) => w.name).join(' и ')}</h1>
      {all ? <Table players={players} title="Все результаты" /> : (
        <div className="podium">
          {[1, 0, 2].filter((i) => top[i]).map((i) => (
            <div key={i} className={`step s${i + 1}`}>
              <div className="who"><span>{top[i].emoji}</span><strong>{top[i].name}</strong><b>{top[i].score}</b></div>
              <div className="block">{top[i].rank}</div>
            </div>
          ))}
        </div>
      )}
      <button className="btn ghost" onClick={() => setAll(!all)}>{all ? 'Пьедестал' : 'Все результаты'}</button>
    </div>
  );
}
