import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { ExtraType, MatchFormat, MatchStatus, PrismaClient, WicketType } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

describe('M2: Match & Ball Read APIs (Integration)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let tempMatchId: string | null = null;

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
    if (tempMatchId) {
      await prisma.match.delete({ where: { id: tempMatchId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
    await app.close();
  });

  it('GET /api/matches lists seeded demo match with scoreboard', async () => {
    const res = await request(app.getHttpServer()).get('/api/matches').expect(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    const demo = res.body.matches.find((m: { slug: string }) => m.slug === 'demo');
    expect(demo).toBeDefined();
    expect(demo.homeTeam.code).toBe('IND');
    expect(demo.awayTeam.code).toBe('AUS');
    expect(demo.scoreboard).toMatchObject({
      battingTeamCode: 'IND',
      bowlingTeamCode: 'AUS',
      oversDisplay: expect.any(String),
      crr: expect.any(Number),
    });
  });

  it('GET /api/matches/:id resolves both slug "demo" and UUID, returning 404 on unknown', async () => {
    const bySlug = await request(app.getHttpServer()).get('/api/matches/demo').expect(200);
    expect(bySlug.body.slug).toBe('demo');

    const byUuid = await request(app.getHttpServer())
      .get(`/api/matches/${bySlug.body.id}`)
      .expect(200);
    expect(byUuid.body.id).toBe(bySlug.body.id);

    const missing = await request(app.getHttpServer())
      .get('/api/matches/does-not-exist')
      .expect(404);
    expect(missing.body.code).toBe('MATCH_NOT_FOUND');
  });

  it('GET /api/matches/:id/squad returns both XIs with roles, captain, and vice-captain', async () => {
    const res = await request(app.getHttpServer()).get('/api/matches/demo/squad').expect(200);
    expect(res.body.matchId).toBe('demo');
    expect(res.body.homeTeam.players).toHaveLength(11);
    expect(res.body.awayTeam.players).toHaveLength(11);
    expect(res.body.homeTeam.captain?.name).toBe('Rohit Sharma');
    expect(res.body.homeTeam.viceCaptain?.name).toBe('Hardik Pandya');
    expect(res.body.awayTeam.captain?.name).toBe('Pat Cummins');
    expect(res.body.awayTeam.viceCaptain?.name).toBe('Travis Head');
    expect(res.body.homeTeam.players[0]).toMatchObject({
      name: 'Rohit Sharma',
      playerRole: 'BAT',
      isCaptain: true,
    });
  });

  it('GET /api/matches/demo/balls validates ?since= parameter cleanly', async () => {
    const missingSince = await request(app.getHttpServer())
      .get('/api/matches/demo/balls')
      .expect(200);
    expect(missingSince.body.since).toBe(0);
    expect(Array.isArray(missingSince.body.balls)).toBe(true);

    const zeroSince = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=0')
      .expect(200);
    expect(zeroSince.body.since).toBe(0);

    const negSince = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=-5')
      .expect(400);
    expect(negSince.body.code).toBe('VALIDATION_ERROR');

    const alphaSince = await request(app.getHttpServer())
      .get('/api/matches/demo/balls?since=abc')
      .expect(400);
    expect(alphaSince.body.code).toBe('VALIDATION_ERROR');
  });

  it('returns accurate /balls?since=, /state, and /scorecard for a populated match', async () => {
    const india = await prisma.team.findUniqueOrThrow({
      where: { code: 'IND' },
      include: { players: { orderBy: { battingOrder: 'asc' } } },
    });
    const aus = await prisma.team.findUniqueOrThrow({
      where: { code: 'AUS' },
      include: { players: { orderBy: { battingOrder: 'asc' } } },
    });

    const slug = `test-p2-${Date.now()}`;
    const striker = india.players[0]!;
    const nonStriker = india.players[1]!;
    const bowler = aus.players.find((p) => p.isBowler)!;

    const match = await prisma.match.create({
      data: {
        slug,
        title: 'Phase 2 Temp Match',
        venue: 'Test Ground',
        format: MatchFormat.T20,
        homeTeamId: india.id,
        awayTeamId: aus.id,
        status: MatchStatus.LIVE,
        currentInnings: 1,
        lastSeq: 3,
      },
    });
    tempMatchId = match.id;

    const innings = await prisma.matchInnings.create({
      data: {
        matchId: match.id,
        inningsNumber: 1,
        battingTeamId: india.id,
        bowlingTeamId: aus.id,
        totalRuns: 5,
        wickets: 1,
        legalBalls: 2,
        strikerId: india.players[2]!.id,
        nonStrikerId: nonStriker.id,
        currentBowlerId: bowler.id,
        nextBatterIndex: 3,
      },
    });

    await prisma.ball.createMany({
      data: [
        {
          matchId: match.id,
          inningsId: innings.id,
          inningsNumber: 1,
          seq: 1,
          overNumber: 1,
          ballNumber: 1,
          strikerId: striker.id,
          nonStrikerId: nonStriker.id,
          bowlerId: bowler.id,
          batterRuns: 4,
          extras: 0,
          extraType: ExtraType.NONE,
          totalRuns: 4,
          bowlerConcededRuns: 4,
          isLegal: true,
          isWicket: false,
          wicketType: WicketType.NONE,
        },
        {
          matchId: match.id,
          inningsId: innings.id,
          inningsNumber: 1,
          seq: 2,
          overNumber: 1,
          ballNumber: 2,
          strikerId: striker.id,
          nonStrikerId: nonStriker.id,
          bowlerId: bowler.id,
          batterRuns: 0,
          extras: 1,
          extraType: ExtraType.WIDE,
          totalRuns: 1,
          bowlerConcededRuns: 1,
          isLegal: false,
          isWicket: false,
          wicketType: WicketType.NONE,
        },
        {
          matchId: match.id,
          inningsId: innings.id,
          inningsNumber: 1,
          seq: 3,
          overNumber: 1,
          ballNumber: 2,
          strikerId: striker.id,
          nonStrikerId: nonStriker.id,
          bowlerId: bowler.id,
          dismissedPlayerId: striker.id,
          batterRuns: 0,
          extras: 0,
          extraType: ExtraType.NONE,
          totalRuns: 0,
          bowlerConcededRuns: 0,
          isLegal: true,
          isWicket: true,
          wicketType: WicketType.BOWLED,
        },
      ],
    });

    const allBalls = await request(app.getHttpServer())
      .get(`/api/matches/${slug}/balls?since=0`)
      .expect(200);
    expect(allBalls.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);

    const sinceOne = await request(app.getHttpServer())
      .get(`/api/matches/${slug}/balls?since=1`)
      .expect(200);
    expect(sinceOne.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);

    const state = await request(app.getHttpServer())
      .get(`/api/matches/${slug}/state`)
      .expect(200);
    expect(state.body.lastSeq).toBe(3);
    expect(state.body.match.scoreboard).toMatchObject({
      runs: 5,
      wickets: 1,
      legalBalls: 2,
      oversDisplay: '0.2',
      crr: 15,
    });
    expect(state.body.match.activePlayers.striker).toMatchObject({
      id: india.players[2]!.id,
      runs: 0,
      ballsFaced: 0,
    });
    expect(state.body.match.activePlayers.nonStriker).toMatchObject({
      id: nonStriker.id,
      runs: 0,
      ballsFaced: 0, // Non-striker never faced; dismissed opener's 2 balls live on the scorecard
    });
    expect(state.body.match.partnership).toEqual({ runs: 0, balls: 0 });

    const scorecard = await request(app.getHttpServer())
      .get(`/api/matches/${slug}/scorecard`)
      .expect(200);
    const inn1 = scorecard.body.innings[0];
    expect(inn1.oversDisplay).toBe('0.2');
    expect(inn1.batting).toHaveLength(11);
    expect(inn1.extras).toEqual({
      total: 1,
      wides: 1,
      noBalls: 0,
      byes: 0,
      legByes: 0,
    });
    const yetToBat = inn1.batting.find(
      (r: { playerId: string }) => r.playerId === india.players[3]!.id,
    );
    expect(yetToBat).toMatchObject({
      runs: 0,
      ballsFaced: 0,
      hasBatted: false,
      isOut: false,
    });
    const strikerRow = inn1.batting.find((r: { playerId: string }) => r.playerId === striker.id);
    expect(strikerRow).toMatchObject({
      runs: 4,
      ballsFaced: 2, // Wide is NOT counted as a ball faced
      fours: 1,
      isOut: true,
    });
    const bowlerRow = inn1.bowling.find((r: { playerId: string }) => r.playerId === bowler.id);
    expect(bowlerRow).toMatchObject({
      legalBalls: 2,
      oversDisplay: '0.2',
      runsConceded: 5,
      wickets: 1,
      maidens: 0,
      wides: 1,
      noBalls: 0,
    });
  });
});
