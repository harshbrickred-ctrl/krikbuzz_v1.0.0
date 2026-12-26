import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly url: string;
  private readonly client: Redis;

  constructor() {
    this.url = process.env.REDIS_URL ?? 'redis://localhost:6379';
    this.client = new Redis(this.url, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }

  getClient(): Redis {
    return this.client;
  }

  createSubClient(): Redis {
    return new Redis(this.url, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
  }

  async publish(channel: string, payload: unknown): Promise<number> {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return this.client.publish(channel, serialized);
  }

  async isHealthy(): Promise<boolean> {
    try {
      const pong = await this.client.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }
}
