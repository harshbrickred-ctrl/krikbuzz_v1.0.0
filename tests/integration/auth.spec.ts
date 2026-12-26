import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

describe('M1: Authentication & Server-Side RBAC (Integration)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const createdEmails: string[] = [];

  const uniqueEmail = (prefix: string): string => {
    const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    createdEmails.push(email.toLowerCase());
    return email;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await prisma.match.updateMany({
      where: { slug: 'demo' },
      data: { simulationActive: false, status: 'SCHEDULED' },
    });
    await prisma.$disconnect();
    await app.close();
  });

  it('POST /api/auth/signup registers a fan with Argon2id hash and returns { token, user }', async () => {
    const email = uniqueEmail('fan-signup');
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Harsh', email, password: 'StrongPassword123' })
      .expect(201);

    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      name: 'Harsh',
      email: email.toLowerCase(),
      role: 'fan',
    });
    expect(res.body.user.id).toEqual(expect.any(String));

    const dbUser = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('POST /api/auth/signup ignores client-supplied role:"admin" and always assigns fan', async () => {
    const email = uniqueEmail('privesc');
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({
        name: 'Sneaky User',
        email,
        password: 'StrongPassword123',
        role: 'admin',
      })
      .expect(201);

    expect(res.body.user.role).toBe('fan');

    const dbUser = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    expect(dbUser?.role).toBe('FAN');
  });

  it('POST /api/auth/signup rejects duplicate email (case-insensitive) with 409 EMAIL_ALREADY_EXISTS', async () => {
    const email = uniqueEmail('duplicate');
    await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'First', email, password: 'StrongPassword123' })
      .expect(201);

    const dup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Second', email: email.toUpperCase(), password: 'StrongPassword123' })
      .expect(409);

    expect(dup.body).toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });
  });

  it('POST /api/auth/signup returns 400 VALIDATION_ERROR on weak password or invalid email', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'A', email: 'not-an-email', password: '123' })
      .expect(400);

    expect(res.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('POST /api/auth/login authenticates valid user and rejects wrong password / unknown email uniformly with 401', async () => {
    const email = uniqueEmail('login-test');
    await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Login Fan', email, password: 'StrongPassword123' })
      .expect(201);

    const ok = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: 'StrongPassword123' })
      .expect(200);

    expect(ok.body.token).toEqual(expect.any(String));
    expect(ok.body.user.role).toBe('fan');

    const badPass = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'WrongPassword999' })
      .expect(401);

    const unknown = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody-here@example.com', password: 'StrongPassword123' })
      .expect(401);

    expect(badPass.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
    expect(badPass.body.message).toBe(unknown.body.message);
  });

  it('GET /api/auth/me restores the authenticated user from a Bearer token', async () => {
    const email = uniqueEmail('me-restore');
    const signup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Session Fan', email, password: 'StrongPassword123' })
      .expect(201);

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .expect(200);

    expect(me.body.user).toMatchObject({
      id: signup.body.user.id,
      name: 'Session Fan',
      email: email.toLowerCase(),
      role: 'fan',
    });

    const missing = await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    expect(missing.body.code).toBe('UNAUTHORIZED');
  });

  it('POST /api/matches/demo/simulate rejects missing and invalid JWT with 401', async () => {
    const noToken = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .send({})
      .expect(401);
    expect(noToken.body.code).toBe('UNAUTHORIZED');

    const badToken = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', 'Bearer not.a.valid.jwt')
      .send({})
      .expect(401);
    expect(badToken.body.code).toBe('UNAUTHORIZED');
  });

  it('POST /api/matches/demo/simulate blocks authenticated fan with 403 FORBIDDEN', async () => {
    const email = uniqueEmail('fan-blocked');
    const signup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Regular Fan', email, password: 'StrongPassword123', role: 'admin' })
      .expect(201);

    const res = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ action: 'start' })
      .expect(403);

    expect(res.body).toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  });

  it('POST /api/matches/:id/simulate allows seeded admin by slug "demo" and by UUID', async () => {
    const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.live').trim().toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345';

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: adminEmail, password: adminPassword })
      .expect(200);

    expect(login.body.user.role).toBe('admin');

    const bySlug = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({})
      .expect(200);

    expect(bySlug.body).toMatchObject({
      matchId: 'demo',
      status: 'LIVE',
      simulationActive: true,
    });

    const demoMatch = await prisma.match.findUniqueOrThrow({ where: { slug: 'demo' } });

    const byUuid = await request(app.getHttpServer())
      .post(`/api/matches/${demoMatch.id}/simulate`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ action: 'stop' })
      .expect(200);

    expect(byUuid.body).toMatchObject({
      matchId: 'demo',
      simulationActive: false,
    });

    const missing = await request(app.getHttpServer())
      .post('/api/matches/non-existent-match/simulate')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ action: 'status' })
      .expect(404);

    expect(missing.body.code).toBe('MATCH_NOT_FOUND');
  });
});
