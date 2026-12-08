import "server-only";

import { promises as fs } from "node:fs";
import path from "node:path";
import type { Redis } from "@upstash/redis";
import { INITIAL_CREDITS } from "@/lib/credits";
import type { Engine } from "@/lib/types";
import { PublicError } from "./fal";
import { getRedis, isVercel } from "./redis";

/* ------------------------------------------------------------------ */
/* Interface : c'est tout ce que le reste du code utilise.              */
/* Pour passer sur une vraie base (Prisma, Supabase, Postgres…), écris   */
/* une autre classe qui implémente CreditStore et change `getStore()`.   */
/* ------------------------------------------------------------------ */

export type JobState = "pending" | "completed" | "refunded";

export interface JobRecord {
  requestId: string;
  userId: string;
  engine: Engine;
  cost: number;
  state: JobState;
  createdAt: number;
}

export interface CreditStore {
  /** Solde de l'utilisateur (créé avec INITIAL_CREDITS s'il n'existe pas). */
  getBalance(userId: string): Promise<number>;
  /** Débit atomique : refusé si le solde est insuffisant. */
  debit(userId: string, amount: number): Promise<{ ok: boolean; balance: number }>;
  credit(userId: string, amount: number): Promise<number>;
  createJob(job: Omit<JobRecord, "state" | "createdAt">): Promise<void>;
  getJob(requestId: string): Promise<JobRecord | null>;
  /**
   * Fait passer une tâche « pending » à « completed » ou « refunded » (rembourse alors son coût).
   * Idempotent : renvoie null si la tâche était déjà réglée, ce qui empêche tout double remboursement.
   */
  settleJob(requestId: string, state: Exclude<JobState, "pending">): Promise<{ job: JobRecord; balance: number } | null>;
}

/* ------------------------------------------------------------------ */
/* Implémentation locale : fichier JSON (.data/meshforge-db.json)       */
/* Persiste entre deux redémarrages. Convient à un serveur unique ;     */
/* en serverless (Vercel), le disque n'est pas persistant → base réelle. */
/* ------------------------------------------------------------------ */

interface DbShape {
  users: Record<string, { balance: number; createdAt: number }>;
  jobs: Record<string, JobRecord>;
}

const JOB_RETENTION_MS = 7 * 24 * 3600_000;

class JsonFileCreditStore implements CreditStore {
  private cache: DbShape | null = null;
  /** File d'attente qui sérialise les accès : pas de double débit en parallèle. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string) {}

  private async load(): Promise<DbShape> {
    if (this.cache) return this.cache;
    try {
      const parsed = JSON.parse(await fs.readFile(this.file, "utf8")) as Partial<DbShape>;
      this.cache = { users: parsed.users ?? {}, jobs: parsed.jobs ?? {} };
    } catch {
      this.cache = { users: {}, jobs: {} };
    }
    return this.cache;
  }

  private async save(db: DbShape) {
    const now = Date.now();
    for (const [id, job] of Object.entries(db.jobs)) {
      if (now - job.createdAt > JOB_RETENTION_MS) delete db.jobs[id];
    }
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
    await fs.rename(tmp, this.file); // écriture atomique
  }

  private run<T>(fn: (db: DbShape) => T | Promise<T>, write: boolean): Promise<T> {
    const next = this.queue.then(async () => {
      const db = await this.load();
      const result = await fn(db);
      if (write) await this.save(db);
      return result;
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private ensureUser(db: DbShape, userId: string) {
    db.users[userId] ??= { balance: INITIAL_CREDITS, createdAt: Date.now() };
    return db.users[userId];
  }

  getBalance(userId: string) {
    return this.run((db) => this.ensureUser(db, userId).balance, true);
  }

  debit(userId: string, amount: number) {
    return this.run((db) => {
      const user = this.ensureUser(db, userId);
      if (user.balance < amount) return { ok: false, balance: user.balance };
      user.balance -= amount;
      return { ok: true, balance: user.balance };
    }, true);
  }

  credit(userId: string, amount: number) {
    return this.run((db) => {
      const user = this.ensureUser(db, userId);
      user.balance += amount;
      return user.balance;
    }, true);
  }

  createJob(job: Omit<JobRecord, "state" | "createdAt">) {
    return this.run((db) => {
      db.jobs[job.requestId] = { ...job, state: "pending", createdAt: Date.now() };
    }, true);
  }

  getJob(requestId: string) {
    return this.run((db) => db.jobs[requestId] ?? null, false);
  }

  settleJob(requestId: string, state: Exclude<JobState, "pending">) {
    return this.run((db) => {
      const job = db.jobs[requestId];
      if (!job || job.state !== "pending") return null;
      job.state = state;
      const user = this.ensureUser(db, job.userId);
      if (state === "refunded") user.balance += job.cost;
      return { job: { ...job }, balance: user.balance };
    }, true);
  }
}

/* ------------------------------------------------------------------ */
/* Implémentation production : Upstash Redis (opérations atomiques Lua) */
/* ------------------------------------------------------------------ */

const BALANCE_TTL_S = 400 * 24 * 3600; // compte anonyme inactif depuis ~13 mois → supprimé
const JOB_TTL_S = 7 * 24 * 3600;

// Crée le solde s'il n'existe pas, puis débite seulement si le solde suffit.
const DEBIT = `
redis.call('SET', KEYS[1], ARGV[1], 'NX')
redis.call('EXPIRE', KEYS[1], ARGV[3])
local b = tonumber(redis.call('GET', KEYS[1]))
local amount = tonumber(ARGV[2])
if b < amount then return {0, b} end
return {1, redis.call('DECRBY', KEYS[1], amount)}
`;

const CREDIT = `
redis.call('SET', KEYS[1], ARGV[1], 'NX')
redis.call('EXPIRE', KEYS[1], ARGV[3])
return redis.call('INCRBY', KEYS[1], ARGV[2])
`;

const BALANCE = `
redis.call('SET', KEYS[1], ARGV[1], 'NX')
redis.call('EXPIRE', KEYS[1], ARGV[2])
return tonumber(redis.call('GET', KEYS[1]))
`;

// Règle une tâche « pending » une seule fois ; rembourse si demandé. Renvoie le solde, ou -1 si déjà réglée.
const SETTLE = `
if redis.call('HGET', KEYS[1], 'state') ~= 'pending' then return -1 end
redis.call('HSET', KEYS[1], 'state', ARGV[1])
local balKey = ARGV[2] .. redis.call('HGET', KEYS[1], 'userId')
if ARGV[1] == 'refunded' then
  return redis.call('INCRBY', balKey, tonumber(redis.call('HGET', KEYS[1], 'cost')))
end
return tonumber(redis.call('GET', balKey) or '0')
`;

class RedisCreditStore implements CreditStore {
  constructor(private readonly redis: Redis) {}

  private balanceKey = (userId: string) => `mf:bal:${userId}`;
  private jobKey = (requestId: string) => `mf:job:${requestId}`;

  async getBalance(userId: string) {
    return Number(await this.redis.eval(BALANCE, [this.balanceKey(userId)], [INITIAL_CREDITS, BALANCE_TTL_S]));
  }

  async debit(userId: string, amount: number) {
    const [ok, balance] = await this.redis.eval<unknown[], [number, number]>(DEBIT, [this.balanceKey(userId)], [INITIAL_CREDITS, amount, BALANCE_TTL_S]);
    return { ok: ok === 1, balance: Number(balance) };
  }

  async credit(userId: string, amount: number) {
    return Number(await this.redis.eval(CREDIT, [this.balanceKey(userId)], [INITIAL_CREDITS, amount, BALANCE_TTL_S]));
  }

  async createJob(job: Omit<JobRecord, "state" | "createdAt">) {
    const key = this.jobKey(job.requestId);
    await this.redis.hset(key, { ...job, state: "pending", createdAt: Date.now() });
    await this.redis.expire(key, JOB_TTL_S);
  }

  async getJob(requestId: string): Promise<JobRecord | null> {
    const raw = await this.redis.hgetall<Record<string, unknown>>(this.jobKey(requestId));
    if (!raw || !raw.userId) return null;
    return {
      requestId: String(raw.requestId),
      userId: String(raw.userId),
      engine: raw.engine as Engine,
      cost: Number(raw.cost),
      state: raw.state as JobState,
      createdAt: Number(raw.createdAt),
    };
  }

  async settleJob(requestId: string, state: Exclude<JobState, "pending">) {
    const balance = Number(await this.redis.eval(SETTLE, [this.jobKey(requestId)], [state, "mf:bal:"]));
    if (balance < 0) return null;
    const job = await this.getJob(requestId);
    return job ? { job, balance } : null;
  }
}

/* ------------------------------------------------------------------ */
/* Choix du stockage                                                    */
/*  1. Redis configuré (UPSTASH_* ou KV_*)  → Redis (production)          */
/*  2. Sur Vercel sans Redis                → erreur claire (le disque n'y */
/*     est pas persistant : les crédits seraient perdus ou contournables) */
/*  3. Sinon (ton PC)                       → fichier .data/ local        */
/* ------------------------------------------------------------------ */

/* Une seule instance par processus (survit au rechargement à chaud en dev). */
const globalForStore = globalThis as unknown as { __meshforgeStore?: CreditStore };

export function getStore(): CreditStore {
  if (globalForStore.__meshforgeStore) return globalForStore.__meshforgeStore;
  const redis = getRedis();
  if (redis) {
    globalForStore.__meshforgeStore = new RedisCreditStore(redis);
  } else if (isVercel) {
    throw new PublicError(
      503,
      "storage_not_configured",
      "Stockage des crédits non configuré : connecte Upstash Redis au projet Vercel (onglet Storage), puis redéploie.",
    );
  } else {
    globalForStore.__meshforgeStore = new JsonFileCreditStore(path.join(process.cwd(), ".data", "meshforge-db.json"));
  }
  return globalForStore.__meshforgeStore;
}
