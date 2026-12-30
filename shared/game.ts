import type { BaseState, Phase, PublicPlayer, Question, QuestionView } from './types';

const randomInt = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
/** запас на доставку ответа по сети после нуля на таймере */
export const GRACE_MS = 800;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 20;
export const TIMES = [10, 15, 20, 30];
const INTRO_MS = 3500;
const AUTO_MS = 7000;
const EMOJI = ['🎅','🤶','⛄','🦌','🎄','🐧','🐻','🦊','🐰','🐯','🦁','🐼','🐨','🐸','🦉','🐙','🦄','🐺','🐹','🐱','🐶','🐲'];

export interface Player {
  id: string; token: string; name: string; emoji: string;
  score: number; gained: number; answer: number | null; answerMs: number;
}

export interface RoomData {
  code: string;
  questions: Question[];
  timeLimit: number;
  auto: boolean;
  phase: Phase;
  qIndex: number;
  paused: boolean;
  remainingMs: number;
  durationMs: number;
  players: Player[];
  /** номер партии в комнате: чтобы ответы прошлой игры не попали в новую */
  game: number;
}

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

export class GameError extends Error {}

export class Room {
  private timer?: number;
  private deadline = 0;
  connections = new Map<string, number>();

  constructor(public data: RoomData, private onChange: () => void) {
    // после перезапуска сервера идущая игра ждёт ведущего на паузе
    if (['intro', 'question'].includes(data.phase)) data.paused = true;
    else if (['reveal', 'scores'].includes(data.phase)) data.auto = false;
  }

  static create(code: string, questions: Question[], timeLimit: number, auto: boolean, onChange: () => void) {
    if (!questions.length) throw new GameError('Выберите хотя бы один вопрос');
    if (!TIMES.includes(timeLimit)) throw new GameError('Недопустимое время на вопрос');
    // перемешиваем варианты, чтобы правильный ответ не стоял на одном месте
    const mixed = questions.map((q) => {
      const order = shuffle([0, 1, 2, 3]);
      return { ...q, options: order.map((i) => q.options[i]), correct: order.indexOf(q.correct) };
    });
    return new Room({ code, questions: mixed, timeLimit, auto, phase: 'lobby', qIndex: -1, paused: false, remainingMs: 0, durationMs: 0, players: [], game: 0 }, onChange);
  }

  // ---------- игроки ----------
  /** приводит список игроков в соответствие с занятыми местами; очки сохраняются при переподключении */
  sync(slots: Record<string, { uid: string; name: string }>) {
    const next: Player[] = [];
    const used = new Set(this.data.players.map((p) => p.emoji));
    for (const [id, slot] of Object.entries(slots)) {
      const old = this.data.players.find((p) => p.id === id && (p.token === slot.uid || p.name === slot.name));
      if (old) { old.token = slot.uid; next.push(old); continue; }
      const emoji = EMOJI.find((e) => !used.has(e)) ?? '🎄';
      used.add(emoji);
      next.push({ id, token: slot.uid, name: slot.name, emoji, score: 0, gained: 0, answer: null, answerMs: 0 });
    }
    this.data.players = next;
  }

  kick(id: string) {
    const p = this.data.players.find((x) => x.id === id);
    if (!p) return;
    this.data.players = this.data.players.filter((x) => x !== p);
    this.connections.delete(id);
    this.checkAllAnswered();
  }

  answer(playerId: string, qIndex: number, option: number, msLeft?: number) {
    const d = this.data;
    const p = d.players.find((x) => x.id === playerId);
    if (!p) throw new GameError('Вы не в игре');
    if (d.phase !== 'question' || qIndex !== d.qIndex) throw new GameError('Приём ответов закрыт');
    if (d.paused) throw new GameError('Игра на паузе');
    if (p.answer !== null) throw new GameError('Ответ уже принят');
    if (!Number.isInteger(option) || option < 0 || option > 3) throw new GameError('Неверный вариант');
    const left = msLeft ?? this.remaining();
    if (left <= 0) throw new GameError('Время вышло');
    p.answer = option;
    p.answerMs = left;
    this.checkAllAnswered();
  }

  /** досрочно закрываем вопрос, когда ответили все, кто сейчас на связи */
  checkAllAnswered() {
    const d = this.data;
    if (d.phase !== 'question' || d.paused) return;
    const online = d.players.filter((p) => this.connections.get(p.id));
    if (online.length && online.every((p) => p.answer !== null)) this.reveal();
  }

  // ---------- ход игры ----------
  remaining() {
    return this.data.paused ? this.data.remainingMs : this.deadline ? Math.max(0, this.deadline - Date.now()) : 0;
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.deadline = Date.now() + ms;
    const grace = this.data.phase === 'question' ? GRACE_MS : 0;
    this.timer = setTimeout(() => { this.advance(); this.onChange(); }, ms + grace) as unknown as number;
  }

  private stopTimer() { clearTimeout(this.timer); this.deadline = 0; this.data.paused = false; this.data.remainingMs = 0; }

  private enter(phase: Phase, ms = 0) {
    this.stopTimer();
    this.data.phase = phase;
    this.data.durationMs = ms;
    if (ms) this.schedule(ms);
  }

  private advance() {
    const { phase } = this.data;
    if (phase === 'intro') this.enter('question', this.data.timeLimit * 1000);
    else if (phase === 'question') this.reveal();
    else if (phase === 'reveal') this.enter('scores', this.data.auto ? AUTO_MS : 0);
    else if (phase === 'scores') this.nextQuestion();
  }

  private nextQuestion() {
    const d = this.data;
    if (d.qIndex + 1 >= d.questions.length) return this.enter('final');
    d.qIndex++;
    d.players.forEach((p) => { p.answer = null; p.gained = 0; p.answerMs = 0; });
    this.enter('intro', INTRO_MS);
  }

  private reveal() {
    const d = this.data;
    const q = d.questions[d.qIndex];
    const total = d.durationMs || d.timeLimit * 1000;
    d.players.forEach((p) => {
      // 500 очков за верный ответ и до 500 за скорость
      p.gained = p.answer === q.correct ? 500 + Math.round(500 * Math.min(1, p.answerMs / total)) : 0;
      p.score += p.gained;
    });
    this.enter('reveal', d.auto ? AUTO_MS : 0);
  }

  start() {
    if (this.data.phase !== 'lobby') throw new GameError('Игра уже идёт');
    if (this.data.players.length < MIN_PLAYERS) throw new GameError(`Нужно минимум ${MIN_PLAYERS} игрока`);
    this.data.game++;
    this.nextQuestion();
  }

  /** «Дальше»: вопрос → ответ → таблица → следующий вопрос */
  next() {
    if (this.data.phase === 'lobby' || this.data.phase === 'final') return;
    this.advance();
  }

  skip() {
    if (!['intro', 'question'].includes(this.data.phase)) throw new GameError('Пропустить можно только до показа ответа');
    this.nextQuestion();
  }

  pause() {
    if (this.data.paused || !this.deadline) return;
    this.data.remainingMs = this.remaining();
    this.data.paused = true;
    clearTimeout(this.timer);
  }

  resume() {
    if (!this.data.paused) return;
    this.data.paused = false;
    this.schedule(this.data.remainingMs);
    this.checkAllAnswered();
  }

  addTime(sec: number) {
    if (this.data.phase !== 'question') return;
    const left = Math.max(1000, this.remaining() + sec * 1000);
    this.data.durationMs = Math.max(this.data.durationMs, left);
    if (this.data.paused) this.data.remainingMs = left; else this.schedule(left);
  }

  finish() {
    if (this.data.phase === 'lobby') throw new GameError('Игра ещё не началась');
    // идущий вопрос при досрочном завершении не засчитывается
    this.data.players.forEach((p) => { p.gained = 0; });
    this.enter('final');
  }

  /** остановить и вернуться в лобби (игроки остаются) */
  reset() {
    this.enter('lobby');
    this.data.qIndex = -1;
    this.data.players.forEach((p) => { p.score = 0; p.gained = 0; p.answer = null; });
  }

  dispose() { clearTimeout(this.timer); }

  // ---------- представления ----------
  ranking(): PublicPlayer[] {
    const sorted = [...this.data.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru'));
    const hidden = this.data.phase === 'question';
    return sorted.map((p) => ({
      id: p.id, name: p.name, emoji: p.emoji, score: p.score, gained: hidden ? 0 : p.gained,
      connected: !!this.connections.get(p.id), answered: p.answer !== null,
      rank: 1 + sorted.filter((o) => o.score > p.score).length,
    }));
  }

  base(): BaseState {
    const d = this.data;
    return { code: d.code, phase: d.phase, qIndex: d.qIndex, total: d.questions.length, timeLimit: d.timeLimit, paused: d.paused, remainingMs: this.remaining(), durationMs: d.durationMs, auto: d.auto, playerCount: d.players.length };
  }

  /** вопрос без правильного ответа, пока идёт приём */
  questionView(): QuestionView | undefined {
    const d = this.data;
    if (!['question', 'reveal'].includes(d.phase)) return undefined;
    const q = d.questions[d.qIndex];
    return { category: q.category, text: q.text, options: q.options, ...(d.phase === 'reveal' ? { correct: q.correct } : {}) };
  }

  distribution() {
    return this.data.phase === 'reveal' ? [0, 1, 2, 3].map((i) => this.data.players.filter((p) => p.answer === i).length) : undefined;
  }
}
