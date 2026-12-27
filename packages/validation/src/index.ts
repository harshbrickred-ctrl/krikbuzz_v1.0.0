import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  INSTANCE_ID: z.string().min(1).default('api-1'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.live'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('Admin@12345'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  MAX_ACTIVE_SIMULATIONS: z.coerce.number().int().min(1).max(20).default(5),
  AUTO_START_DEMO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  AI_PROVIDER: z.enum(['groq', 'gemini', 'mock']).default('groq'),
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_MODEL_FAST: z.string().default('llama-3.1-8b-instant'),
  GROQ_MODEL_SMART: z.string().default('llama-3.3-70b-versatile'),
  GEMINI_API_KEY: z.string().optional().default(''),
  // Live tester deploy has no email delivery; enable only on that environment.
  EXPOSE_DEV_RESET_CODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const merged: Record<string, string | undefined> = { ...raw };
  // Railway and other PaaS hosts inject PORT; prefer it over local API_PORT.
  if (merged.PORT && merged.PORT.trim().length > 0) {
    merged.API_PORT = merged.PORT;
  }
  return EnvSchema.parse(merged);
}

export const SignupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1).max(128),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

export const ResetPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  code: z.string().trim().min(6).max(64),
  newPassword: z.string().min(8).max(128),
});

export const PredictionBucketSchema = z.enum(['0-5', '6-10', '11+']);

export const CreatePredictionSchema = z
  .object({
    overNumber: z.number().int().min(1).max(20).optional(),
    over: z.number().int().min(1).max(20).optional(),
    innings: z.number().int().min(1).max(2).optional(),
    bucket: PredictionBucketSchema,
  })
  .refine((data) => data.overNumber !== undefined || data.over !== undefined, {
    message: 'overNumber is required',
    path: ['overNumber'],
  })
  .transform((data) => ({
    overNumber: (data.overNumber ?? data.over) as number,
    innings: data.innings,
    bucket: data.bucket,
  }));

export const CreateChatMessageSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

export const AskMatchSchema = z.object({
  question: z.string().trim().min(2).max(300),
});

export const SimulateControlSchema = z
  .object({
    action: z.enum(['start', 'stop', 'status', 'reset']).default('start'),
    intervalMs: z.number().int().min(500).max(3000).optional(),
  })
  .default({ action: 'start' });

export const InningsSummaryOutputSchema = z.object({
  highlights: z.array(z.string().trim().min(3).max(200)).min(2).max(5),
  battingSummary: z.string().trim().min(10).max(500),
  bowlingSummary: z.string().trim().min(10).max(500),
});

export type InningsSummaryOutput = z.infer<typeof InningsSummaryOutputSchema>;

export const PlayerRoleSchema = z.enum(['BAT', 'BOWL', 'ALL', 'WK']);

export const PlayerInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  playerRole: PlayerRoleSchema,
  battingOrder: z.number().int().min(1).max(11),
  isBowler: z.boolean().default(false),
});

export const SquadPlayersSchema = z
  .array(PlayerInputSchema)
  .length(11, 'A T20 playing XI must contain exactly 11 players')
  .superRefine((players, ctx) => {
    const orders = new Set<number>();
    let bowlerCount = 0;

    for (let i = 0; i < players.length; i += 1) {
      const p = players[i]!;
      if (orders.has(p.battingOrder)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate batting order ${p.battingOrder}; batting orders 1–11 must be unique`,
          path: [i, 'battingOrder'],
        });
      }
      orders.add(p.battingOrder);
      if (p.isBowler) bowlerCount += 1;
    }

    if (bowlerCount < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Squad must include at least 2 bowlers for over rotation',
        path: ['players'],
      });
    }
  });

const LeadershipOrdersSchema = {
  captainBattingOrder: z.number().int().min(1).max(11),
  viceCaptainBattingOrder: z.number().int().min(1).max(11),
};

function refineDistinctLeaders(
  data: { captainBattingOrder: number; viceCaptainBattingOrder: number },
  ctx: z.RefinementCtx,
) {
  if (data.captainBattingOrder === data.viceCaptainBattingOrder) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Captain and vice-captain must be different players',
      path: ['viceCaptainBattingOrder'],
    });
  }
}

export const CreateTeamSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(10)
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z0-9]+$/.test(v), {
        message: 'Team code must contain only uppercase letters and numbers',
      }),
    name: z.string().trim().min(2).max(100),
    players: SquadPlayersSchema,
    ...LeadershipOrdersSchema,
  })
  .superRefine(refineDistinctLeaders);

export const UpdateTeamSquadSchema = z
  .object({
    players: SquadPlayersSchema,
    ...LeadershipOrdersSchema,
  })
  .superRefine(refineDistinctLeaders);

export const CreateMatchSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .transform((v) => v.toLowerCase())
      .refine((v) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v), {
        message: 'Slug must be URL-safe kebab-case (e.g. ind-vs-eng-2026)',
      }),
    title: z.string().trim().min(3).max(150),
    venue: z.string().trim().min(2).max(150),
    format: z.enum(['T20']).default('T20'),
    homeTeamId: z.string().uuid('Valid homeTeamId UUID is required'),
    awayTeamId: z.string().uuid('Valid awayTeamId UUID is required'),
    simulationIntervalMs: z.number().int().min(500).max(3000).optional().default(2500),
    battingFirst: z.enum(['home', 'away']).optional().default('home'),
  })
  .refine((data) => data.homeTeamId !== data.awayTeamId, {
    message: 'Home team and away team must be different',
    path: ['awayTeamId'],
  });

export const UpdateMatchSchema = z
  .object({
    title: z.string().trim().min(3).max(150).optional(),
    venue: z.string().trim().min(2).max(150).optional(),
    simulationIntervalMs: z.number().int().min(500).max(3000).optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.venue !== undefined ||
      data.simulationIntervalMs !== undefined,
    {
      message: 'At least one field (title, venue, simulationIntervalMs) must be provided',
    },
  );

export type PlayerInput = z.infer<typeof PlayerInputSchema>;
export type CreateTeamInput = z.infer<typeof CreateTeamSchema>;
export type UpdateTeamSquadInput = z.infer<typeof UpdateTeamSquadSchema>;
export type CreateMatchInput = z.infer<typeof CreateMatchSchema>;
export type UpdateMatchInput = z.infer<typeof UpdateMatchSchema>;

