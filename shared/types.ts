export type Phase = 'lobby' | 'intro' | 'question' | 'reveal' | 'scores' | 'final';

export const CATEGORIES = [
  'Русский Новый год и Рождество',
  'Советские новогодние фильмы',
  'Русская музыка и песни',
  'Смешные вопросы',
  'Логика и загадки',
  'Общие знания',
  'Мемы и поп-культура',
] as const;

export interface Question {
  id: number;
  category: string;
  text: string;
  options: string[];
  correct: number;
}

export interface QuizSet { id: number; name: string; questionIds: number[] }

export interface PublicPlayer {
  id: string;
  name: string;
  emoji: string;
  score: number;
  gained: number;
  connected: boolean;
  answered: boolean;
  rank: number;
}

export interface BaseState {
  code: string;
  phase: Phase;
  qIndex: number;
  total: number;
  timeLimit: number;
  paused: boolean;
  /** сколько миллисекунд осталось в текущей фазе (часы устройств не важны) */
  remainingMs: number;
  durationMs: number;
  auto: boolean;
  playerCount: number;
}

export interface QuestionView {
  category: string;
  text: string;
  options: string[];
  /** присутствует только после окончания приёма ответов */
  correct?: number;
}

export interface ScreenState extends BaseState {
  role: 'screen';
  joinUrl: string;
  qr: string;
  players: PublicPlayer[];
  answeredCount: number;
  question?: QuestionView;
  distribution?: number[];
}

export interface PlayerState extends BaseState {
  role: 'player';
  me: PublicPlayer;
  question?: QuestionView;
  myAnswer: number | null;
}

export interface HostState extends BaseState {
  role: 'host';
  players: PublicPlayer[];
  answeredCount: number;
  question?: QuestionView & { correct: number };
  questions: { text: string; category: string }[];
}

export interface Ack { ok: boolean; error?: string; [k: string]: unknown }
