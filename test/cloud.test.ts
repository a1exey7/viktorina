// Партия облачной версии: телевизор, ведущий и 20 игроков под настоящими правилами доступа.
import assert from 'node:assert/strict';
import { createClient } from '../client/src/net/client';
import { memoryDb, memoryServer } from './memdb';

const PIN = 'long-test-pin';
const server = memoryServer(PIN);
const make = (uid: string) => {
  const c = createClient(Promise.resolve(memoryDb(server, uid)), 'https://example.test/quiz/');
  const box: { c: typeof c; s?: any; events: string[] } = { c, events: [] };
  c.bus.on('state', (s) => { box.s = s; });
  c.bus.on('kicked', () => box.events.push('kicked'));
  return box;
};
const ok = async (p: Promise<any>) => { const r = await p; assert.ok(r.ok, r.error); return r; };
const until = async (f: () => unknown, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error('Не дождались: ' + what); await new Promise((r) => setTimeout(r, 20)); }
};
const step = (s: string) => console.log('✔', s);
const denied = (f: () => unknown, what: string) => assert.throws(f, /нет доступа/, what);

const tv = make('tv'), host = make('host');
let room = '';
const tvCode = await tv.c.tvRegister('', (r) => { room = r; });
await assert.rejects(host.c.hostLogin('wrong'), /Неверный пароль/);
await host.c.hostLogin(PIN);
const lib = await host.c.api('/library');
assert.equal(lib.questions.length, 56);
step('вход по паролю, 56 вопросов загружены в базу');

const { code } = await ok(host.c.send('host:create', { tv: tvCode, questionIds: lib.questions.slice(0, 4).map((q: any) => q.id), timeLimit: 10, auto: false }));
await until(() => room === code, 'телевизор получил комнату');
await ok(tv.c.send('screen:attach', { code, qr: async () => 'qr' }));
await ok(host.c.send('host:attach', { code }));
await until(() => tv.s?.phase === 'lobby', 'лобби');
assert.equal(tv.s.joinUrl, `https://example.test/quiz/play/?room=${code}`);
step(`комната ${code} появилась на телевизоре`);

const players = Array.from({ length: 20 }, (_, i) => make(`p${i}`));
for (const [i, p] of players.entries()) await ok(p.c.send('player:join', { code, name: `Игрок ${i + 1}` }));
const extra = make('extra');
assert.match((await extra.c.send('player:join', { code, name: 'Лишний' })).error!, /максимум 20/);
assert.match((await extra.c.send('player:join', { code, name: 'игрок 1' })).error!, /занято/);
await until(() => tv.s.playerCount === 20 && tv.s.players.every((p: any) => p.connected), '20 игроков');
step('20 игроков подключились, 21-й отклонён');

const cmd = (c: string, x: object = {}) => ok(host.c.send('host:cmd', { code, cmd: c, ...x }));
const secret = () => JSON.parse(server.read('tv', `rooms/${code}/secret/state`));
const right = () => { const s = secret(); return s.questions[s.qIndex].correct as number; };
const all = (qi: number) => until(() => players.every((p) => p.s?.phase === 'question' && p.s.qIndex === qi), `вопрос ${qi + 1}`);

await cmd('start'); await all(0);
assert.equal(players[0].s.question.correct, undefined);
denied(() => server.read('p0', `rooms/${code}/secret`), 'игрок видит ответы');
denied(() => server.read('p0', 'library'), 'игрок видит базу вопросов');
denied(() => server.write('p0', `rooms/${code}/pub`, { phase: 'x' }), 'игрок меняет игру');
denied(() => server.write('p0', `rooms/${code}/slots/s1`, { uid: 'p0', name: 'Вор' }), 'игрок занял чужое место');
denied(() => server.write('p0', 'admins/p0', 'guess'), 'подбор пароля');
denied(() => server.write('p0', `rooms/${code}/answers/g1q0/s1`, { option: 0, at: { '.sv': 'timestamp' } }), 'ответ за другого');
step('правильный ответ и чужие данные игрокам недоступны');

const good = right();
await ok(players[0].c.send('player:answer', { qIndex: 0, option: good }));
assert.match((await players[0].c.send('player:answer', { qIndex: 0, option: good })).error!, /уже принят/);
denied(() => server.write('p0', `rooms/${code}/answers/g1q0/s0`, { option: 1, at: { '.sv': 'timestamp' } }), 'переписал ответ');
await new Promise((r) => setTimeout(r, 1000));
for (let i = 1; i < 20; i++) await ok(players[i].c.send('player:answer', { qIndex: 0, option: i < 10 ? good : (good + 1) % 4 }));
await until(() => tv.s.phase === 'reveal', 'досрочное закрытие');
const score = (name: string) => tv.s.players.find((p: any) => p.name === name).score;
assert.equal(tv.s.players.filter((p: any) => p.score > 0).length, 10);
assert.ok(score('Игрок 1') > score('Игрок 2') && score('Игрок 2') >= 500);
assert.equal(tv.s.distribution.reduce((a: number, b: number) => a + b), 20);
step(`20 ответов, повтор отклонён; быстрый ${score('Игрок 1')}, на секунду позже ${score('Игрок 2')}`);

await cmd('next'); await until(() => tv.s.phase === 'scores', 'таблица');
await cmd('next'); await all(1);
await cmd('pause');
await until(() => players[1].s.paused, 'пауза');
assert.match((await players[1].c.send('player:answer', { qIndex: 1, option: 0 })).error!, /паузе/);
await cmd('resume');

// отключение и возвращение: то же устройство и другой браузер с тем же именем
const before = score('Игрок 6');
players[5].c.detach(); server.drop('p5');
await until(() => !tv.s.players.find((p: any) => p.name === 'Игрок 6').connected, 'офлайн');
players[5] = make('p5');
await ok(players[5].c.send('player:resume', { code }));
await until(() => players[5].s?.me.score === before, 'очки вернулись');
players[6].c.detach(); server.drop('p6');
const score7 = score('Игрок 7');
players[6] = make('p6-new');
await ok(players[6].c.send('player:join', { code, name: 'Игрок 7' }));
await until(() => players[6].s?.me.score === score7, 'очки по имени');
step('переподключение сохраняет очки');

// телевизор перезагрузили
tv.c.detach(); server.drop('tv');
const tv2 = make('tv');
await tv2.c.tvRegister(tvCode, () => {});
await ok(tv2.c.send('screen:attach', { code, qr: async () => 'qr' }));
await until(() => tv2.s?.paused && tv2.s.playerCount === 20 && tv2.s.qIndex === 1, 'восстановление');
assert.equal(tv2.s.players.find((p: any) => p.name === 'Игрок 7').score, score7);
step('после перезагрузки телевизора игра восстановлена на паузе');

await cmd('resume'); await cmd('skip');
await until(() => tv2.s.phase === 'question' && tv2.s.qIndex === 2, 'пропуск');
const victim = tv2.s.players.find((p: any) => p.name === 'Игрок 20');
await cmd('kick', { playerId: victim.id });
await until(() => tv2.s.playerCount === 19 && players[19].events.includes('kicked'), 'удаление');
assert.equal((await players[19].c.send('player:join', { code, name: 'Снова' })).ok, false);
step('пропуск вопроса и удаление игрока');

await cmd('next'); await until(() => tv2.s.phase === 'reveal', 'ответ 3');
await cmd('finish'); await until(() => tv2.s.phase === 'final', 'финал');
assert.equal(tv2.s.players[0].rank, 1);
assert.equal(tv2.s.players[0].score, Math.max(...tv2.s.players.map((p: any) => p.score)));
await until(() => Object.keys(server.read('host', 'results') ?? {}).length === 1, 'результаты');
step(`победитель ${tv2.s.players[0].name} (${tv2.s.players[0].score}), итог сохранён`);

const second = await ok(host.c.send('host:create', { tv: tvCode, questionIds: [1, 2], timeLimit: 30, auto: true }));
assert.notEqual(second.code, code);
assert.equal(server.read('tv', `tv/${tvCode}/room`), second.code);
await cmd('close');
assert.equal(server.read('host', `rooms/${code}`), null);
step('вторая комната создана, первая закрыта');
console.log('\nВсе проверки пройдены.');
process.exit(0);
