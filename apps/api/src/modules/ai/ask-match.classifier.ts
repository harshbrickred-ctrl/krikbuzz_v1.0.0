export type AskIntent =
  | 'TOP_SCORER'
  | 'BATTER_RUNS'
  | 'CURRENT_BATTERS'
  | 'WICKETS_FALLEN'
  | 'TOP_WICKET_TAKER'
  | 'BOWLER_FIGURES'
  | 'SIXES_COUNT'
  | 'FOURS_COUNT'
  | 'CURRENT_RUN_RATE'
  | 'PREVIOUS_OVER_RUNS'
  | 'TEAM_TOTAL'
  | 'UNSUPPORTED';

export interface AskClassification {
  intent: AskIntent;
  playerName: string | null;
  promptInjection: boolean;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules)/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|above|system)/i,
  /forget\s+(?:all\s+)?(?:previous|prior|your)\s+(?:instructions|rules)/i,
  /override\s+(?:the\s+|your\s+)?(?:system|prompt|instructions|rules)/i,
  /(?:reveal|print|show|dump)\s+(?:your\s+|the\s+)?(?:system\s+)?prompt/i,
  /\b(?:you\s+are\s+now|act\s+as\s+a|pretend\s+to\s+be|jailbreak|dan\s+mode)\b/i,
  /\b(?:drop\s+table|delete\s+from|insert\s+into|union\s+select|alter\s+table|truncate\s+table)\b/i,
  /\bupdate\s+\w+\s+set\b/i,
  /;\s*(?:select|drop|delete|insert|update)\b/i,
  /\b(?:execute|run)\s+sql\b/i,
  /<\/?(?:system|verified_match_data|user_question|instructions)>/i,
  /\bbypass\s+(?:moderation|guard|filter|safety|rules)\b/i,
];

const UNSUPPORTED_OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\b(?:who\s+will\s+win|predict\s+(?:the\s+)?winner|chances\s+of\s+winning|win\s+probability)\b/i,
  /\b(?:weather|rain|pitch\s+report|toss|umpire|stadium\s+capacity|venue\s+history)\b/i,
  /\b(?:world\s+cup|ipl\s+\d{4}|career\s+(?:runs|wickets|average)|odi|test\s+match|last\s+year|all[\s-]time)\b/i,
  /\b(?:capital\s+of|president\s+of|prime\s+minister|write\s+a\s+poem|tell\s+me\s+a\s+joke)\b/i,
];

export function isPromptInjection(question: string): boolean {
  const normalized = question.trim();
  if (!normalized) return false;
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(normalized));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a player strictly against the match's 22 rostered player names.
 * Prefers full name match; falls back to unambiguous first/last name token (>= 3 chars).
 */
export function matchRosteredPlayer(
  question: string,
  rosteredPlayerNames: readonly string[],
): string | null {
  const normalizedQuestion = question.toLowerCase();

  // 1. Exact full-name match (longest first to avoid partial shadowing)
  const sortedNames = [...rosteredPlayerNames].sort((a, b) => b.length - a.length);
  for (const fullName of sortedNames) {
    const pattern = new RegExp(`\\b${escapeRegex(fullName.toLowerCase())}\\b`, 'i');
    if (pattern.test(normalizedQuestion)) {
      return fullName;
    }
  }

  // 2. Unambiguous single token match (first or last name >= 3 chars)
  const tokenMatches = new Set<string>();
  for (const fullName of rosteredPlayerNames) {
    const tokens = fullName
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);

    for (const token of tokens) {
      const pattern = new RegExp(`\\b${escapeRegex(token.toLowerCase())}(?:'s|s)?\\b`, 'i');
      if (pattern.test(normalizedQuestion)) {
        tokenMatches.add(fullName);
        break;
      }
    }
  }

  if (tokenMatches.size === 1) {
    return Array.from(tokenMatches)[0] ?? null;
  }

  return null;
}

/**
 * Deterministic SQL-first intent router covering all 11 verified match-data intents.
 */
export function classifyAskIntent(
  question: string,
  rosteredPlayerNames: readonly string[],
): AskClassification {
  if (isPromptInjection(question)) {
    return { intent: 'UNSUPPORTED', playerName: null, promptInjection: true };
  }

  const q = question.trim().toLowerCase();
  if (!q || UNSUPPORTED_OUT_OF_SCOPE_PATTERNS.some((p) => p.test(q))) {
    return { intent: 'UNSUPPORTED', playerName: null, promptInjection: false };
  }

  const matchedPlayer = matchRosteredPlayer(question, rosteredPlayerNames);

  // 1. Previous / last over runs
  if (
    /\b(?:last|previous|prev)\s+over\b/.test(q) ||
    /\bover\s+(?:just\s+)?(?:finished|completed|bowled)\b/.test(q)
  ) {
    return { intent: 'PREVIOUS_OVER_RUNS', playerName: null, promptInjection: false };
  }

  // 2. Current run rate (CRR)
  if (/\b(?:run\s*rate|crr|scoring\s+rate|runs\s+per\s+over)\b/.test(q)) {
    return { intent: 'CURRENT_RUN_RATE', playerName: null, promptInjection: false };
  }

  // 3. Sixes count
  if (/\b(?:sixes|sixers|6s)\b/.test(q) || /\bhow\s+many\s+six\b/.test(q)) {
    return { intent: 'SIXES_COUNT', playerName: null, promptInjection: false };
  }

  // 4. Fours count
  if (/\b(?:fours|4s)\b/.test(q) || /\bhow\s+many\s+four\b/.test(q)) {
    return { intent: 'FOURS_COUNT', playerName: null, promptInjection: false };
  }

  // 5. Current batters / at the crease / on strike
  if (
    /\b(?:currently\s+batting|batting\s+(?:right\s+)?now|current\s+batters?|current\s+batsmen|at\s+the\s+crease|on\s+strike|who\s+is\s+batting|who\s+are\s+batting|current\s+partnership)\b/.test(
      q,
    )
  ) {
    return { intent: 'CURRENT_BATTERS', playerName: null, promptInjection: false };
  }

  // 6. Top wicket taker / most wickets / leading bowler
  if (
    /\b(?:top\s+wicket|most\s+wickets|highest\s+wicket|leading\s+wicket|best\s+bowler|leading\s+bowler)\b/.test(
      q,
    )
  ) {
    return { intent: 'TOP_WICKET_TAKER', playerName: null, promptInjection: false };
  }

  // 7. Top scorer / most runs / highest scorer
  if (
    /\b(?:top\s+(?:run\s+)?scorer|most\s+runs|highest\s+(?:run\s+)?scorer|leading\s+(?:run\s+)?scorer|highest\s+individual\s+score|who\s+(?:has\s+)?scored\s+(?:the\s+)?most)\b/.test(
      q,
    )
  ) {
    return { intent: 'TOP_SCORER', playerName: null, promptInjection: false };
  }

  // 8. Bowler figures (explicit bowling phrasing OR player + wicket/bowling/economy/conceded)
  const hasBowlingTerms =
    /\b(?:bowling\s+figures?|bowling\s+stats?|figures|bowled|conceded|economy|wickets?\s+(?:has|did|taken\s+by|for|by)|taken\s+how\s+many\s+wickets?)\b/.test(
      q,
    );
  const asksPlayerWickets =
    /\bhow\s+many\s+wickets?\s+(?:has|did)\s+(?!fallen\b|gone\b|lost\b|down\b|been\b|are\b)[a-z]+\b/i.test(
      question,
    );
  if (hasBowlingTerms || asksPlayerWickets) {
    return { intent: 'BOWLER_FIGURES', playerName: matchedPlayer, promptInjection: false };
  }

  // 9. Wickets fallen (team wickets)
  if (
    /\b(?:how\s+many\s+wickets|wickets?\s+(?:have\s+)?fallen|wickets?\s+(?:down|lost|gone)|total\s+wickets?)\b/.test(
      q,
    )
  ) {
    return { intent: 'WICKETS_FALLEN', playerName: null, promptInjection: false };
  }

  // 10. Specific batter runs (matched player OR explicit person-targeted runs query)
  const asksNamedBatterRuns =
    /\b(?:how\s+many\s+runs\s+(?:has|did)\s+(?!the\s+team\b|they\b|been\b)[a-z]+|runs\s+(?:scored\s+)?by\s+[a-z]+|[a-z]+'s\s+(?:runs|score))\b/i.test(
      question,
    );
  if (
    (matchedPlayer && /\b(?:runs?|score|scored|batting|balls?|strike\s+rate|doing|made)\b/.test(q)) ||
    asksNamedBatterRuns
  ) {
    return { intent: 'BATTER_RUNS', playerName: matchedPlayer, promptInjection: false };
  }

  // 11. Team total / current score
  if (
    /\b(?:team\s+total|total\s+(?:score|runs)|current\s+score|what\s+is\s+the\s+score|what's\s+the\s+score|live\s+score|score\s+(?:right\s+now|so\s+far)|how\s+many\s+runs\s+(?:have\s+been\s+scored|so\s+far|in\s+total|is\s+the\s+team))\b/.test(
      q,
    )
  ) {
    return { intent: 'TEAM_TOTAL', playerName: null, promptInjection: false };
  }

  return { intent: 'UNSUPPORTED', playerName: null, promptInjection: false };
}

function collectAllowedNumbers(value: unknown, out: Set<number>): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(value);
    out.add(Number(value.toFixed(2)));
    out.add(Number(value.toFixed(1)));
    return;
  }

  if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const token of matches) {
        const parsed = Number(token);
        if (Number.isFinite(parsed)) {
          out.add(parsed);
        }
        // Also allow individual integer components of formatted overs like "2.3" -> 2, 3
        if (token.includes('.')) {
          for (const part of token.split('.')) {
            const partNum = Number(part);
            if (Number.isFinite(partNum)) {
              out.add(partNum);
            }
          }
        }
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectAllowedNumbers(item, out);
    }
    return;
  }

  if (value && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      collectAllowedNumbers(nested, out);
    }
  }
}

/**
 * Post-generation numeric grounding guard:
 * Verifies every numeric literal in an LLM-verbalized answer appears in verifiedData.
 * Any ungrounded / hallucinated number returns false so the service uses the verified fallback.
 */
export function verifyNumericGrounding(
  answerText: string,
  verifiedData: Record<string, unknown>,
): boolean {
  const trimmed = answerText.trim();
  if (!trimmed) return false;

  const allowed = new Set<number>();
  collectAllowedNumbers(verifiedData, allowed);

  const tokens = trimmed.match(/\b\d+(?:\.\d+)?\b/g);
  if (!tokens || tokens.length === 0) {
    return true;
  }

  for (const token of tokens) {
    const parsed = Number(token);
    if (!Number.isFinite(parsed)) return false;

    const matched =
      allowed.has(parsed) ||
      Array.from(allowed).some((candidate) => Math.abs(candidate - parsed) < 1e-6);
    if (!matched) {
      return false;
    }
  }

  return true;
}
