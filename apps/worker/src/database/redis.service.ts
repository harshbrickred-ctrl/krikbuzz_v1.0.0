import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly pubClient: Redis;
  private readonly subClients: Redis[] = [];

  constructor() {
    const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
    this.pubClient = new Redis(url, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.pubClient.status === 'wait') {
      await this.pubClient.connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      ...this.subClients.map((sub) => sub.quit()),
      this.pubClient.quit(),
    ]);
  }

  getClient(): Redis {
    return this.pubClient;
  }

  getPubClient(): Redis {
    return this.pubClient;
  }

  async createSubClient(): Promise<Redis> {
    const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
    const sub = new Redis(url, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    await sub.connect();
    this.subClients.push(sub);
    return sub;
  }

  async publish(channel: string, payload: unknown): Promise<number> {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return this.pubClient.publish(channel, serialized);
  }
}
