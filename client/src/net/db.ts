/** Минимальный интерфейс базы: в браузере это Firebase, в тестах — симулятор с теми же правилами. */
export interface Db {
  uid: string;
  get(path: string): Promise<any>;
  set(path: string, value: unknown): Promise<void>;
  watch(path: string, cb: (value: any) => void): () => void;
  /** удалить путь, когда устройство отключится */
  removeOnDisconnect(path: string): void;
  onConnection(cb: (online: boolean) => void): void;
  now(): number;
  TIMESTAMP: unknown;
}
