import type { Config } from './config.js';
import type { CacheStore, CheckpointStore, EventStore } from './store/types.js';

export type AppStores = {
  cache: CacheStore;
  events: EventStore;
  checkpoints: CheckpointStore;
};

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    stores: AppStores;
  }
}
