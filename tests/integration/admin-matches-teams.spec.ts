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

function makeElevenPlayers(prefix: string) {
  return Array.from({ length: 11 }, (_, idx) => ({
    name: `${prefix} Player ${idx + 1}`,
    playerRole: idx === 3 ? 'WK' : idx >= 7 ? 'BOWL' : idx >= 5 ? 'ALL' : 'BAT',
    battingOrder: idx + 1,
    isBowler: idx >= 5,
  }));
}

function makeTeamPayload(code: string, name: string, prefix: string) {
  return {
    code,
    name,
    players: makeElevenPlayers(prefix),
    captainBattingOrder: 1,
    viceCaptainBattingOrder: 2,
  };
}

describe('Admin Teams, Match Scheduling & Concurrent Simulation', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminToken: string;
  let fanToken: string;
  let fanUserId: string;
  const createdTeamIds: string[] = [];
  const createdMatchIds: string[] = [];
  const prevMaxSim = process.env.MAX_ACTIVE_SIMULATIONS;

  beforeAll(async () => {
    process.env.AI_PROVIDER = 'mock';
    process.env.MAX_ACTIVE_SIMULATIONS = '2';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.live',
        password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345',
      })
      .expect(200);
    adminToken = adminLogin.body.token;

    const fanEmail = `admin-mgmt-fan-${Date.now()}@example.com`;
    const fanSignup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Mgmt Fan', email: fanEmail, password: 'Password123!' })
      .expect(201);
    fanToken = fanSignup.body.token;
    fanUserId = fanSignup.body.user.id;
  }, 20000);

  afterAll(async () => {
    if (prevMaxSim === undefined) {
      delete process.env.MAX_ACTIVE_SIMULATIONS;
    } else {
      process.env.MAX_ACTIVE_SIMULATIONS = prevMaxSim;
    }

    // Stop demo if we started it
    if (app && adminToken) {
      await request(app.getHttpServer())
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'stop' })
        .catch(() => undefined);
    }

    for (const matchId of createdMatchIds) {
      await prisma.match.delete({ where: { id: matchId } }).catch(() => undefined);
    }
    for (const teamId of createdTeamIds) {
      await prisma.team.delete({ where: { id: teamId } }).catch(() => undefined);
    }
    if (fanUserId) {
      await prisma.user.delete({ where: { id: fanUserId } }).catch(() => undefined);
    }

    await app?.close();
    await prisma.$disconnect();
  });

  it('rejects non-admin team creation with 403 and invalid squads with 400', async () => {
    const code = `T${Date.now().toString().slice(-5)}`;

    await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${fanToken}`)
      .send(makeTeamPayload(code, 'Unauthorized XI', 'Unauth'))
      .expect(403);

    // Fewer than 11 players -> 400
    await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...makeTeamPayload(code, 'Short XI', 'Short'),
        players: makeElevenPlayers('Short').slice(0, 5),
      })
      .expect(400);

    // Fewer than 2 bowlers -> 400
    const noBowlers = makeElevenPlayers('NoBowl').map((p) => ({ ...p, isBowler: false }));
    await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...makeTeamPayload(code, 'No Bowlers XI', 'NoBowl'), players: noBowlers })
      .expect(400);

    // Same captain and vice-captain -> 400
    await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...makeTeamPayload(code, 'Same Leaders XI', 'Same'),
        viceCaptainBattingOrder: 1,
      })
      .expect(400);
  });

  it('creates teams with 11-player squads, schedules new matches, and simulates concurrently with cap enforcement', async () => {
    const suffix = Date.now().toString().slice(-5);
    const codeA = `EN${suffix}`;
    const codeB = `NZ${suffix}`;

    const teamARes = await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(makeTeamPayload(codeA, `England ${suffix}`, 'Eng'))
      .expect(201);
    createdTeamIds.push(teamARes.body.id);
    expect(teamARes.body.playerCount).toBe(11);
    expect(teamARes.body.bowlerCount).toBe(6);
    expect(teamARes.body.captain?.battingOrder).toBe(1);
    expect(teamARes.body.viceCaptain?.battingOrder).toBe(2);
    expect(teamARes.body.players[0].isCaptain).toBe(true);
    expect(teamARes.body.players[1].isViceCaptain).toBe(true);

    // Duplicate team code -> 409
    await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(makeTeamPayload(codeA, 'Duplicate Team', 'Dup'))
      .expect(409);

    const teamBRes = await request(app.getHttpServer())
      .post('/api/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(makeTeamPayload(codeB, `New Zealand ${suffix}`, 'NZ'))
      .expect(201);
    createdTeamIds.push(teamBRes.body.id);

    // Same home & away team -> 400
    await request(app.getHttpServer())
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: `invalid-same-${suffix}`,
        title: 'Invalid Same Team',
        venue: 'Test Ground',
        homeTeamId: teamARes.body.id,
        awayTeamId: teamARes.body.id,
      })
      .expect(400);

    // Create Match 1
    const slug1 = `eng-vs-nz-${suffix}`;
    const match1Res = await request(app.getHttpServer())
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: slug1,
        title: 'England vs New Zealand — 1st T20I',
        venue: 'Lord\'s, London',
        homeTeamId: teamARes.body.id,
        awayTeamId: teamBRes.body.id,
        simulationIntervalMs: 1500,
      })
      .expect(201);
    createdMatchIds.push(match1Res.body.id);
    expect(match1Res.body.status).toBe('SCHEDULED');
    expect(match1Res.body.scoreboard?.battingTeamCode).toBe(codeA);

    const squadRes = await request(app.getHttpServer())
      .get(`/api/matches/${slug1}/squad`)
      .expect(200);
    expect(squadRes.body.homeTeam.players).toHaveLength(11);
    expect(squadRes.body.awayTeam.players).toHaveLength(11);
    expect(squadRes.body.homeTeam.captain?.name).toBe('Eng Player 1');
    expect(squadRes.body.homeTeam.viceCaptain?.name).toBe('Eng Player 2');
    expect(squadRes.body.awayTeam.captain?.name).toBe('NZ Player 1');
    expect(squadRes.body.awayTeam.viceCaptain?.name).toBe('NZ Player 2');

    // Duplicate slug -> 409
    await request(app.getHttpServer())
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: slug1,
        title: 'Duplicate Slug Match',
        venue: 'Oval',
        homeTeamId: teamARes.body.id,
        awayTeamId: teamBRes.body.id,
      })
      .expect(409);

    // Create Match 2
    const slug2 = `nz-vs-eng-${suffix}`;
    const match2Res = await request(app.getHttpServer())
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug: slug2,
        title: 'New Zealand vs England — 2nd T20I',
        venue: 'Eden Park, Auckland',
        homeTeamId: teamBRes.body.id,
        awayTeamId: teamARes.body.id,
        simulationIntervalMs: 2000,
      })
      .expect(201);
    createdMatchIds.push(match2Res.body.id);

    // PATCH scheduled match
    const patched = await request(app.getHttpServer())
      .patch(`/api/matches/${slug2}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ venue: 'Sky Stadium, Wellington' })
      .expect(200);
    expect(patched.body.venue).toBe('Sky Stadium, Wellington');

    // Ensure demo is stopped before testing concurrency cap of 2
    await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    // Start both demo and match1 concurrently (2 active == MAX_ACTIVE_SIMULATIONS)
    const startDemo = await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start', intervalMs: 2000 })
      .expect(200);
    expect(startDemo.body.simulationActive).toBe(true);

    const startMatch1 = await request(app.getHttpServer())
      .post(`/api/matches/${slug1}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start', intervalMs: 1500 })
      .expect(200);
    expect(startMatch1.body.simulationActive).toBe(true);

    // Starting a 3rd match should hit MAX_ACTIVE_SIMULATIONS=2 -> 409
    const capRes = await request(app.getHttpServer())
      .post(`/api/matches/${slug2}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' })
      .expect(409);
    expect(capRes.body.code).toBe('SIMULATION_LIMIT_REACHED');

    // Stop match1 & demo, then delete match2 (SCHEDULED)
    await request(app.getHttpServer())
      .post(`/api/matches/${slug1}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/matches/${slug2}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });
});
