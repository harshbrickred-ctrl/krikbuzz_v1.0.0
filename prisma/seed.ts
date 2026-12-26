import path from 'node:path';
import dotenv from 'dotenv';
import argon2 from 'argon2';
import { MatchFormat, MatchStatus, PlayerRole, PrismaClient, Role } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const prisma = new PrismaClient();

interface SeedPlayer {
  name: string;
  playerRole: PlayerRole;
  battingOrder: number;
  isBowler: boolean;
}

const INDIA_XI: SeedPlayer[] = [
  { name: 'Rohit Sharma', playerRole: PlayerRole.BAT, battingOrder: 1, isBowler: false },
  { name: 'Shubman Gill', playerRole: PlayerRole.BAT, battingOrder: 2, isBowler: false },
  { name: 'Virat Kohli', playerRole: PlayerRole.BAT, battingOrder: 3, isBowler: false },
  { name: 'Suryakumar Yadav', playerRole: PlayerRole.BAT, battingOrder: 4, isBowler: false },
  { name: 'Rishabh Pant', playerRole: PlayerRole.WK, battingOrder: 5, isBowler: false },
  { name: 'Hardik Pandya', playerRole: PlayerRole.ALL, battingOrder: 6, isBowler: true },
  { name: 'Ravindra Jadeja', playerRole: PlayerRole.ALL, battingOrder: 7, isBowler: true },
  { name: 'Axar Patel', playerRole: PlayerRole.ALL, battingOrder: 8, isBowler: true },
  { name: 'Kuldeep Yadav', playerRole: PlayerRole.BOWL, battingOrder: 9, isBowler: true },
  { name: 'Jasprit Bumrah', playerRole: PlayerRole.BOWL, battingOrder: 10, isBowler: true },
  { name: 'Arshdeep Singh', playerRole: PlayerRole.BOWL, battingOrder: 11, isBowler: true },
];

const AUSTRALIA_XI: SeedPlayer[] = [
  { name: 'Travis Head', playerRole: PlayerRole.BAT, battingOrder: 1, isBowler: false },
  { name: 'Mitchell Marsh', playerRole: PlayerRole.ALL, battingOrder: 2, isBowler: true },
  { name: 'Steve Smith', playerRole: PlayerRole.BAT, battingOrder: 3, isBowler: false },
  { name: 'Glenn Maxwell', playerRole: PlayerRole.ALL, battingOrder: 4, isBowler: true },
  { name: 'Marcus Stoinis', playerRole: PlayerRole.ALL, battingOrder: 5, isBowler: true },
  { name: 'Josh Inglis', playerRole: PlayerRole.WK, battingOrder: 6, isBowler: false },
  { name: 'Tim David', playerRole: PlayerRole.BAT, battingOrder: 7, isBowler: false },
  { name: 'Pat Cummins', playerRole: PlayerRole.BOWL, battingOrder: 8, isBowler: true },
  { name: 'Mitchell Starc', playerRole: PlayerRole.BOWL, battingOrder: 9, isBowler: true },
  { name: 'Adam Zampa', playerRole: PlayerRole.BOWL, battingOrder: 10, isBowler: true },
  { name: 'Josh Hazlewood', playerRole: PlayerRole.BOWL, battingOrder: 11, isBowler: true },
];

async function hashPassword(plaintext: string): Promise<string> {
  return argon2.hash(plaintext, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

async function seedUsers(): Promise<void> {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.live').trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345';
  const adminHash = await hashPassword(adminPassword);

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      name: 'Krikbuzz Admin',
      role: Role.ADMIN,
      passwordHash: adminHash,
    },
    create: {
      name: 'Krikbuzz Admin',
      email: adminEmail,
      role: Role.ADMIN,
      passwordHash: adminHash,
    },
  });

  const fanHash = await hashPassword('Fan@12345');
  await prisma.user.upsert({
    where: { email: 'fan@krikbuzz.live' },
    update: {
      name: 'Demo Fan',
      role: Role.FAN,
    },
    create: {
      name: 'Demo Fan',
      email: 'fan@krikbuzz.live',
      role: Role.FAN,
      passwordHash: fanHash,
    },
  });
}

async function seedTeamWithPlayers(
  code: string,
  name: string,
  roster: SeedPlayer[],
  captainName: string,
  viceCaptainName: string,
): Promise<{ teamId: string; playersByName: Map<string, string> }> {
  const team = await prisma.team.upsert({
    where: { code },
    update: { name },
    create: { code, name },
  });

  const playersByName = new Map<string, string>();
  for (const player of roster) {
    const saved = await prisma.player.upsert({
      where: {
        teamId_battingOrder: {
          teamId: team.id,
          battingOrder: player.battingOrder,
        },
      },
      update: {
        name: player.name,
        playerRole: player.playerRole,
        isBowler: player.isBowler,
      },
      create: {
        teamId: team.id,
        name: player.name,
        playerRole: player.playerRole,
        battingOrder: player.battingOrder,
        isBowler: player.isBowler,
      },
    });
    playersByName.set(saved.name, saved.id);
  }

  const captainId = playersByName.get(captainName);
  const viceCaptainId = playersByName.get(viceCaptainName);
  if (!captainId || !viceCaptainId) {
    throw new Error(`Captain or vice-captain missing from ${code} roster.`);
  }

  await prisma.team.update({
    where: { id: team.id },
    data: { captainId, viceCaptainId },
  });

  return { teamId: team.id, playersByName };
}

async function seedDemoMatch(): Promise<void> {
  const india = await seedTeamWithPlayers(
    'IND',
    'India',
    INDIA_XI,
    'Rohit Sharma',
    'Hardik Pandya',
  );
  const australia = await seedTeamWithPlayers(
    'AUS',
    'Australia',
    AUSTRALIA_XI,
    'Pat Cummins',
    'Travis Head',
  );

  const match = await prisma.match.upsert({
    where: { slug: 'demo' },
    update: {
      title: 'India vs Australia — T20 Live Demo',
      venue: 'Wankhede Stadium, Mumbai',
      format: MatchFormat.T20,
      homeTeamId: india.teamId,
      awayTeamId: australia.teamId,
    },
    create: {
      slug: 'demo',
      title: 'India vs Australia — T20 Live Demo',
      venue: 'Wankhede Stadium, Mumbai',
      format: MatchFormat.T20,
      homeTeamId: india.teamId,
      awayTeamId: australia.teamId,
      status: MatchStatus.SCHEDULED,
      currentInnings: 1,
      lastSeq: 0,
      simulationActive: false,
      simulationIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 2500),
    },
  });

  const strikerId = india.playersByName.get('Rohit Sharma') ?? null;
  const nonStrikerId = india.playersByName.get('Shubman Gill') ?? null;
  const openingBowlerId = australia.playersByName.get('Mitchell Starc') ?? null;

  await prisma.matchInnings.upsert({
    where: {
      matchId_inningsNumber: {
        matchId: match.id,
        inningsNumber: 1,
      },
    },
    update: {},
    create: {
      matchId: match.id,
      inningsNumber: 1,
      battingTeamId: india.teamId,
      bowlingTeamId: australia.teamId,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      targetRuns: null,
      strikerId,
      nonStrikerId,
      currentBowlerId: openingBowlerId,
      lastOverBowlerId: null,
      nextBatterIndex: 2,
      isCompleted: false,
    },
  });
}

async function main(): Promise<void> {
  await seedUsers();
  await seedDemoMatch();
  console.log('Seed completed: Admin, Demo Fan, IND/AUS (22 players), and demo match ready.');
}

main()
  .catch((err: unknown) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
