'use client';

import {
  CheckCircle2,
  KeyRound,
  MailCheck,
  MessageSquareText,
  Radio,
  ShieldCheck,
  Target,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { BrandMark } from '../../components/ui/illustrations';
import { Badge, cn } from '../../components/ui/primitives';

export type AuthScreenMode = 'signin' | 'signup' | 'forgot' | 'reset';

interface AuthWorkflowIllustrationProps {
  mode: AuthScreenMode;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

const SIGNIN_STEPS = [
  {
    step: '01',
    title: 'Zero-Gap Live Ball Stream',
    detail: 'Persisted outbox events replayed over native WebSockets with monotonic sequence numbers.',
    telemetry: 'SEQ #142 · 4 RUNS',
    tone: 'blue' as const,
    Icon: Radio,
  },
  {
    step: '02',
    title: 'Over-by-Over Predictions',
    detail: 'Lock your run bucket before delivery #1 and climb the live match leaderboard.',
    telemetry: 'OV 14 · 6–10 · +10 PTS',
    tone: 'live' as const,
    Icon: Target,
  },
  {
    step: '03',
    title: 'Moderated Chat & Grounded AI',
    detail: 'Fail-closed fan chat moderation paired with SQL-verified Ask the Match telemetry.',
    telemetry: 'SQL-VERIFIED',
    tone: 'neutral' as const,
    Icon: MessageSquareText,
  },
];

const SIGNUP_STEPS = [
  {
    step: '01',
    title: 'Create Your Fan Profile',
    detail: 'Argon2id-secured fan account with server-enforced role permissions.',
    telemetry: 'ROLE · FAN',
    tone: 'live' as const,
    Icon: UserCheck,
  },
  {
    step: '02',
    title: 'Join the Live Match Room',
    detail: 'Connect to the zero-gap WebSocket stream and sync every delivery as it happens.',
    telemetry: 'WS · <1S SYNC',
    tone: 'blue' as const,
    Icon: Radio,
  },
  {
    step: '03',
    title: 'Predict Overs & Climb Ranks',
    detail: 'Earn +10 for exact over buckets, +3 for adjacent calls, and join moderated fan chat.',
    telemetry: '+10 / +3 PTS',
    tone: 'neutral' as const,
    Icon: Trophy,
  },
];

export function AuthWorkflowIllustration({ mode }: AuthWorkflowIllustrationProps) {
  const isRecovery = mode === 'forgot' || mode === 'reset';
  const isSignup = mode === 'signup';
  const pipelineSteps = isSignup ? SIGNUP_STEPS : SIGNIN_STEPS;

  const recoverySteps = [
    {
      step: '01',
      title: 'Request 6-Digit Code',
      detail: 'A single-use code is hashed with SHA-256 and stored in Redis for 15 minutes.',
      status: mode === 'forgot' ? 'active' : 'done',
      Icon: MailCheck,
    },
    {
      step: '02',
      title: 'Verify Email & Code',
      detail: 'Enter the 6-digit recovery code to authorize a password change.',
      status: mode === 'reset' ? 'active' : 'pending',
      Icon: KeyRound,
    },
    {
      step: '03',
      title: 'Argon2id Password Update',
      detail: 'Your new password is salted and hashed, and the reset token is immediately purged.',
      status: 'pending',
      Icon: ShieldCheck,
    },
  ] as const;

  return (
    <aside
      aria-label="Krikbuzz Live workflow overview"
      className="flex h-full flex-col justify-between rounded-lg border border-rule bg-panel p-6 text-ink sm:p-8"
    >
      {/* Top brand bar */}
      <div className="flex items-center justify-between border-b border-rule pb-4">
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-7 w-7" />
          <div className="leading-none">
            <span className="block text-sm font-bold tracking-tight text-ink">Krikbuzz Live</span>
            <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.1em] text-inkMuted">
              Broadcast Match Platform
            </span>
          </div>
        </div>
        <Badge tone="live">
          <span className="h-1.5 w-1.5 rounded-full bg-pavilionLive" aria-hidden="true" />
          {isRecovery ? 'Recovery' : isSignup ? 'Onboarding' : 'Live Sync'}
        </Badge>
      </div>

      {/* Restrained typographic workflow rail */}
      <div className="my-6 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {!isRecovery ? (
            <motion.div
              key={isSignup ? 'workflow-signup' : 'workflow-signin'}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className="space-y-6"
            >
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                  {isSignup ? 'Fan Onboarding Workflow' : 'Match Centre Workflow'}
                </p>
                <h2 className="mt-1.5 text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {isSignup
                    ? 'Join the live broadcast in under 30 seconds.'
                    : 'From delivery to scoreboard in real time.'}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-inkMuted">
                  {isSignup
                    ? 'Create your fan account to lock over predictions, climb the live leaderboard, and join moderated match chat.'
                    : 'Sign in to synchronize live WebSocket telemetry, lock over predictions, and participate in moderated match rooms.'}
                </p>
              </div>

              <div className="relative pl-6">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-2 h-[calc(100%-16px)] w-3 overflow-visible"
                  viewBox="0 0 12 220"
                  preserveAspectRatio="none"
                >
                  <line
                    x1="6"
                    y1="0"
                    x2="6"
                    y2="220"
                    stroke="rgb(var(--kb-rule))"
                    strokeWidth="1.5"
                  />
                  <line
                    x1="6"
                    y1="0"
                    x2="6"
                    y2="220"
                    stroke="rgb(var(--kb-boundary))"
                    strokeWidth="1.5"
                  />
                </svg>

                <ol className="divide-y divide-rule">
                  {pipelineSteps.map(({ step, title, detail, telemetry, tone, Icon }) => (
                    <li key={step} className="relative py-3.5 first:pt-0 last:pb-0">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[22px] top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-pavilion bg-panel first:top-1"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-pavilion" />
                      </span>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Icon
                            strokeWidth={1.5}
                            className="h-4 w-4 shrink-0 text-ink"
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-ink">{title}</span>
                        </div>
                        <Badge tone={tone} className="text-[10px]">
                          {telemetry}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-inkMuted">{detail}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="workflow-recovery"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className="space-y-6"
            >
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                  Account Recovery Workflow
                </p>
                <h2 className="mt-1.5 text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  Reset your password in three verified steps.
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-inkMuted">
                  Recovery codes expire automatically after 15 minutes and are invalidated the
                  moment your new password is saved.
                </p>
              </div>

              <div className="relative pl-6">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-2 h-[calc(100%-16px)] w-3 overflow-visible"
                  viewBox="0 0 12 200"
                  preserveAspectRatio="none"
                >
                  <line x1="6" y1="0" x2="6" y2="200" stroke="rgb(var(--kb-rule))" strokeWidth="1.5" />
                  <motion.line
                    x1="6"
                    y1="0"
                    x2="6"
                    y2="200"
                    stroke="rgb(var(--kb-boundary))"
                    strokeWidth="2"
                    initial={false}
                    animate={{ pathLength: mode === 'forgot' ? 0.35 : 0.78 }}
                    transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
                  />
                </svg>

                <ol className="divide-y divide-rule">
                  {recoverySteps.map(({ step, title, detail, status, Icon }) => {
                    const isActive = status === 'active';
                    const isDone = status === 'done';
                    return (
                      <li
                        key={step}
                        className={cn(
                          'relative py-3.5 first:pt-0 last:pb-0 transition-opacity',
                          !isActive && !isDone && 'opacity-70',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute -left-[22px] top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full border',
                            isActive || isDone
                              ? 'border-action bg-action'
                              : 'border-rule bg-panel',
                          )}
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              isActive || isDone ? 'bg-onAccent' : 'bg-inkMuted/40',
                            )}
                          />
                        </span>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isDone ? (
                              <CheckCircle2
                                strokeWidth={1.75}
                                className="h-4 w-4 shrink-0 text-pavilion"
                                aria-hidden="true"
                              />
                            ) : (
                              <Icon
                                strokeWidth={1.5}
                                className={cn(
                                  'h-4 w-4 shrink-0',
                                  isActive ? 'text-pavilion' : 'text-inkMuted',
                                )}
                                aria-hidden="true"
                              />
                            )}
                            <span className="text-sm font-semibold text-ink">{title}</span>
                          </div>
                          <Badge tone={isDone || isActive ? 'live' : 'neutral'} className="text-[10px]">
                            {isDone ? 'Done' : isActive ? 'Current' : `Step ${step}`}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-inkMuted">{detail}</p>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom telemetry strip */}
      <div className="grid grid-cols-1 gap-2 border-t border-rule pt-4 font-mono text-[10px] uppercase tracking-[0.06em] text-inkMuted min-[400px]:grid-cols-3">
        <div>
          <span className="block font-semibold text-ink">Native WS</span>
          <span>Zero-gap replay</span>
        </div>
        <div>
          <span className="block font-semibold text-ink">Argon2id</span>
          <span>Salted auth</span>
        </div>
        <div>
          <span className="block font-semibold text-ink">Redis TTL</span>
          <span>15m recovery</span>
        </div>
      </div>
    </aside>
  );
}
