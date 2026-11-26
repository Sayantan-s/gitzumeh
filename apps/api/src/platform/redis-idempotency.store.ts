import { Inject, Injectable } from '@nestjs/common';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

// Lua scripts from the @nestjs/idempotency docs ("Store keys in Redis instead"): each
// method is one atomic script on one key.
const ACQUIRE = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call('HSET', KEYS[1], 'state', 'in-flight', 'fp', ARGV[1], 'owner', ARGV[2])
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
  return {1}
end
local r = redis.call('HMGET', KEYS[1], 'state', 'fp', 'resp')
return {0, r[1], r[2], r[3]}
`;
const COMPLETE = `
if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'state', 'completed', 'resp', ARGV[2])
redis.call('HDEL', KEYS[1], 'owner')
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1
`;
const RELEASE = `
if redis.call('HGET', KEYS[1], 'owner') == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;
const EXTEND = `
if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
`;

type AcquireReply = [1] | [0, 'in-flight' | 'completed', string, string | null];

@Injectable()
export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(
    key: string,
    owner: string,
    fingerprint: string,
    lockTtl: number,
  ): Promise<IdempotencyAcquireResult> {
    const reply = (await this.redis.eval(
      ACQUIRE,
      1,
      this.key(key),
      fingerprint,
      owner,
      lockTtl,
    )) as AcquireReply;
    if (reply[0] === 1) return { state: 'acquired' };
    const [, state, storedFingerprint, response] = reply;
    return state === 'completed'
      ? {
          state,
          fingerprint: storedFingerprint,
          response: JSON.parse(response!) as IdempotencyStoredPayload,
        }
      : { state, fingerprint: storedFingerprint };
  }

  async complete(
    key: string,
    owner: string,
    response: IdempotencyStoredPayload,
    ttl: number,
  ): Promise<boolean> {
    return (
      (await this.redis.eval(
        COMPLETE,
        1,
        this.key(key),
        owner,
        JSON.stringify(response),
        ttl,
      )) === 1
    );
  }

  async release(key: string, owner: string): Promise<boolean> {
    return (await this.redis.eval(RELEASE, 1, this.key(key), owner)) === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    return (
      (await this.redis.eval(EXTEND, 1, this.key(key), owner, lockTtl)) === 1
    );
  }

  private key(key: string) {
    return `devtrack:idem:${key}`;
  }
}
