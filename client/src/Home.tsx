import { useEffect, useState } from 'react';
import { Garland, Snow, Tree, socket } from './common';

export function Home() {
  const [code, setCode] = useState('');
  const [db, setDb] = useState(socket.connected ? '🟢 База на связи' : '⏳ Подключаемся к базе…');
  useEffect(() => { const up = () => setDb('🟢 База на связи'); socket.on('connect', up); return () => socket.off('connect', up); }, []);
  return (
    <main className="home">
      <Snow /><Garland /><Tree className="left" /><Tree className="right" />
      <h1 className="title">Новогодняя<br />викторина</h1>
      <form className="card" onSubmit={(e) => { e.preventDefault(); location.href = `play/?room=${code}`; }}>
        <input inputMode="numeric" maxLength={4} placeholder="Код комнаты" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <button className="btn gold" disabled={code.length !== 4}>Войти в игру</button>
      </form>
      <a className="btn ghost" href="host/">Я ведущий</a>
      <a className="btn ghost" href="tv/">Это телевизор</a>
      <p>{db}</p>
    </main>
  );
}
