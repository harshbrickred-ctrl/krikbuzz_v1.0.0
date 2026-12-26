import {
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProvider,
} from './types';

const ABUSIVE_PATTERNS: Array<{ pattern: RegExp; category: string; reason: string }> = [
  {
    pattern: /\b(kill|murder|shoot|bomb|die)\b/i,
    category: 'violence',
    reason: 'Violent threat detected',
  },
  {
    pattern: /\b(hate\s+you|racist|slur|bigot)\b/i,
    category: 'hate',
    reason: 'Hate speech detected',
  },
  {
    pattern: /\b(idiot|stupid|moron|loser|trash|abuse|shut\s*up)\b/i,
    category: 'harassment',
    reason: 'Harassment or personal attack detected',
  },
  {
    pattern: /\b(fuck|shit|bastard|bitch|asshole|crap|damn)\b/i,
    category: 'profanity',
    reason: 'Profanity detected',
  },
  {
    pattern: /\b(free\s+money|buy\s+crypto|spam|scam|click\s+here)\b|https?:\/\//i,
    category: 'spam',
    reason: 'Spam or promotional link detected',
  },
];

export class MockAiProvider implements AiProvider {
  readonly name = 'mock';
  private nextErrors: Error[] = [];
  private nextRawResponse: string | null = null;

  /**
   * Test hook: causes the next `complete()` call to reject with the given error.
   */
  setNextError(err: Error | null): void {
    this.nextErrors = err ? [err] : [];
  }

  /**
   * Test hook: queues sequential errors for upcoming `complete()` calls (e.g. testing 3 retries).
   */
  setNextErrors(errors: Error[]): void {
    this.nextErrors = [...errors];
  }

  /**
   * Test hook: forces the next `complete()` call to return raw content (e.g. malformed JSON).
   */
  setNextRawResponse(content: string | null): void {
    this.nextRawResponse = content;
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const startedAt = Date.now();

    if (this.nextErrors.length > 0) {
      const err = this.nextErrors.shift() as Error;
      throw err;
    }

    if (this.nextRawResponse !== null) {
      const content = this.nextRawResponse;
      this.nextRawResponse = null;
      return {
        content,
        provider: this.name,
        model: 'mock-deterministic',
        latencyMs: Date.now() - startedAt,
      };
    }

    if (req.task === 'moderation') {
      for (const rule of ABUSIVE_PATTERNS) {
        if (rule.pattern.test(req.userPrompt)) {
          return {
            content: JSON.stringify({
              allowed: false,
              category: rule.category,
              reason: rule.reason,
            }),
            provider: this.name,
            model: 'mock-moderation',
            latencyMs: Date.now() - startedAt,
          };
        }
      }
      return {
        content: JSON.stringify({
          allowed: true,
          category: 'safe',
          reason: 'Acceptable cricket fan chat',
        }),
        provider: this.name,
        model: 'mock-moderation',
        latencyMs: Date.now() - startedAt,
      };
    }

    if (req.task === 'commentary') {
      return {
        content: this.buildMockCommentary(req.userPrompt),
        provider: this.name,
        model: 'mock-commentary',
        latencyMs: Date.now() - startedAt,
      };
    }

    if (req.task === 'innings_summary') {
      return {
        content: this.buildMockInningsSummary(req.userPrompt),
        provider: this.name,
        model: 'mock-summary',
        latencyMs: Date.now() - startedAt,
      };
    }

    if (req.task === 'ask_answer') {
      return {
        content: this.buildMockAskAnswer(req.userPrompt),
        provider: this.name,
        model: 'mock-ask',
        latencyMs: Date.now() - startedAt,
      };
    }

    return {
      content: 'Verified match statistics processed.',
      provider: this.name,
      model: 'mock-general',
      latencyMs: Date.now() - startedAt,
    };
  }

  private buildMockAskAnswer(userPrompt: string): string {
    const match = userPrompt.match(
      /<verified_match_data>\s*([\s\S]*?)\s*<\/verified_match_data>/,
    );
    if (!match?.[1]) {
      return '';
    }
    try {
      const payload = JSON.parse(match[1]) as { summaryText?: string };
      return payload.summaryText ?? '';
    } catch {
      return '';
    }
  }

  private buildMockCommentary(userPrompt: string): string {
    try {
      const facts = JSON.parse(userPrompt) as {
        striker?: string;
        bowler?: string;
        batterRuns?: number;
        extras?: number;
        extraType?: string;
        totalRuns?: number;
        isWicket?: boolean;
        wicketType?: string;
        teamScore?: string;
        oversDisplay?: string;
      };
      const striker = facts.striker ?? 'The batter';
      const bowler = facts.bowler ?? 'the bowler';
      const score = facts.teamScore ?? '';
      if (facts.isWicket) {
        const w = (facts.wicketType ?? 'out').toLowerCase().replace('_', ' ');
        return `Wicket! ${striker} is out (${w}) off ${bowler}, moving the score to ${score}.`;
      }
      if (facts.extraType === 'WIDE' || facts.extraType === 'NO_BALL') {
        const label = facts.extraType === 'WIDE' ? 'Wide' : 'No-ball';
        return `${label} from ${bowler} adds ${facts.totalRuns ?? 1} to take the score to ${score}.`;
      }
      if (facts.batterRuns === 6) {
        return `SIX! ${striker} clears the ropes off ${bowler}; score moves to ${score}.`;
      }
      if (facts.batterRuns === 4) {
        return `FOUR! ${striker} collects four runs off ${bowler}; score ${score}.`;
      }
      if ((facts.batterRuns ?? 0) === 0 && (facts.extras ?? 0) === 0) {
        return `Dot ball by ${bowler} to ${striker}; score remains ${score}.`;
      }
      return `${striker} takes ${facts.totalRuns ?? 1} run${(facts.totalRuns ?? 1) === 1 ? '' : 's'} off ${bowler}; score ${score}.`;
    } catch {
      return 'Delivery completed and recorded on the scoreboard.';
    }
  }

  private buildMockInningsSummary(userPrompt: string): string {
    try {
      const snap = JSON.parse(userPrompt) as {
        battingTeam?: string;
        totalRuns?: number;
        wickets?: number;
        oversDisplay?: string;
        crr?: number;
        topBatters?: Array<{ name: string; runs: number; balls: number }>;
        topBowlers?: Array<{
          name: string;
          wickets: number;
          runsConceded: number;
          overs?: string;
          oversDisplay?: string;
        }>;
        powerplayRuns?: number;
        deathRuns?: number;
        powerplay?: { runs: number; wickets: number };
        deathOvers?: { runs: number; wickets: number };
      };
      const topBatter = snap.topBatters?.[0];
      const topBowler = snap.topBowlers?.[0];
      const bowlerOvers = topBowler?.oversDisplay ?? topBowler?.overs ?? '0.0';
      const ppRuns = snap.powerplay?.runs ?? snap.powerplayRuns ?? 0;
      const deathRuns = snap.deathOvers?.runs ?? snap.deathRuns ?? 0;
      const highlights = [
        topBatter
          ? `${topBatter.name} led the innings with ${topBatter.runs} runs off ${topBatter.balls} balls.`
          : `${snap.battingTeam ?? 'The batting side'} posted ${snap.totalRuns ?? 0}/${snap.wickets ?? 0}.`,
        `Powerplay yielded ${ppRuns} runs while the death overs added ${deathRuns} runs.`,
        topBowler
          ? `${topBowler.name} topped the bowling chart with ${topBowler.wickets}/${topBowler.runsConceded} in ${bowlerOvers} overs.`
          : `The bowling unit restricted the innings to ${snap.crr ?? 0} runs per over.`,
      ];
      const battingSummary = `${snap.battingTeam ?? 'Batting side'} finished on ${snap.totalRuns ?? 0}/${snap.wickets ?? 0} in ${snap.oversDisplay ?? '0.0'} overs at ${snap.crr ?? 0} RPO.`;
      const bowlingSummary = topBowler
        ? `${topBowler.name} returned the best figures of ${topBowler.wickets}/${topBowler.runsConceded} from ${bowlerOvers} overs.`
        : `Bowlers claimed ${snap.wickets ?? 0} wickets across ${snap.oversDisplay ?? '0.0'} overs.`;

      return JSON.stringify({ highlights, battingSummary, bowlingSummary });
    } catch {
      return JSON.stringify({
        highlights: ['Innings completed.', 'Key wickets shaped the phase.', 'Target set for the chase.'],
        battingSummary: 'Innings batting summary recorded.',
        bowlingSummary: 'Innings bowling summary recorded.',
      });
    }
  }
}
