export type Checkpoint = {
  job: string;
  cursor: string;
  deleted: number;
  updatedAt: Date;
};

export type MemoryInfo = {
  usedMemoryBytes: number;
  keyCount: number;
};

export type ScanResult = {
  cursor: string;
  keys: string[];
};

export interface CacheStore {
  readonly kind: 'memory' | 'redis';
  keys(pattern: string): Promise<string[]>;
  scan(cursor: string, pattern: string, count: number): Promise<ScanResult>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  ttl(key: string): Promise<number>;
  del(keys: string[]): Promise<number>;
  flushPrefix(prefix: string): Promise<void>;
  memory(): Promise<MemoryInfo>;
  countWithoutTtl(prefix: string): Promise<number>;
  close(): Promise<void>;
}

export interface EventStore {
  readonly kind: 'memory' | 'postgres';
  seedExpired(count: number, payload: string): Promise<number>;
  countExpired(): Promise<number>;
  countAll(): Promise<number>;
  deleteExpiredBatch(batchSize: number, afterId: number): Promise<{ deleted: number; lastId: number }>;
  listExpiredIds(): Promise<number[]>;
  deleteByIds(ids: number[]): Promise<number>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

export interface CheckpointStore {
  get(job: string): Promise<Checkpoint | undefined>;
  save(job: string, cursor: string, deleted: number): Promise<Checkpoint>;
  clear(job: string): Promise<void>;
  close(): Promise<void>;
}
