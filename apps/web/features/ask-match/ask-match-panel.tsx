'use client';

import { LogIn, Mic, MicOff, Send, Volume2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { AlertBanner, Badge, Button, buttonStyles } from '../../components/ui/primitives';
import { apiClient, ApiError, type AskMatchResultDto } from '../../lib/api-client';

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many runs were scored in the last over?',
  'How many sixes have been hit?',
  'Who is batting right now?',
  'Who is bowling right now?',
  'What is the current partnership?',
  'What happened on the last ball?',
] as const;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<SpeechRecognitionAlternativeLike>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AskMatchPanel({
  matchId,
  token,
}: {
  matchId: string;
  token: string | null;
}) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskMatchResultDto[]>([]);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);

  useEffect(() => {
    setVoiceSupported(getSpeechRecognitionCtor() !== null);
    setTtsSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
  }, []);

  const submitQuestion = async (raw: string) => {
    if (!token) return;
    const trimmed = raw.trim();
    if (trimmed.length < 2) {
      setError('Please enter a question of at least 2 characters.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.askMatch(matchId, token, trimmed);
      setHistory((prev) => [result, ...prev].slice(0, 10));
      setQuestion('');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to query match statistics right now.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const handleVoiceInput = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || listening) return;

    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript.trim()) {
        setQuestion(transcript.trim());
        void submitQuestion(transcript.trim());
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const speakAnswer = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="flex h-full flex-col divide-y divide-rule">
      <div className="space-y-3.5 p-4">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-ink">
            Ask the Match
          </h2>
          <p className="mt-0.5 text-xs text-inkMuted">
            Ask about scores, players, and the current match. Answers are checked against live data.
          </p>
        </div>

        {!token ? (
          <div className="rounded border border-rule bg-paper p-4 text-center">
            <p className="text-xs text-inkMuted">Sign in to ask live verified match questions.</p>
            <Link
              href="/login"
              className={buttonStyles({ variant: 'primary', size: 'sm', className: 'mt-3 px-3.5' })}
            >
              <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Sign in to Ask AI
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(prompt)}
                  className="min-h-10 rounded-full border border-rule bg-paper px-2.5 py-2 text-xs font-medium text-inkMuted transition-colors hover:border-pavilion hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion disabled:opacity-50 sm:min-h-0 sm:py-1"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-2 min-[400px]:flex-row">
              <label htmlFor="ask-match-input" className="sr-only">
                Ask a question about this match
              </label>
              <input
                id="ask-match-input"
                type="text"
                maxLength={300}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about top scorer, CRR, bowler figures..."
                disabled={loading}
                className="min-w-0 flex-1 rounded-md border border-rule bg-panel px-3 py-2 text-base text-ink placeholder:text-inkMuted transition-colors hover:border-pavilion/50 focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25 sm:text-sm"
              />
              <div className="flex gap-2">
                {voiceSupported && (
                  <Button
                    variant={listening ? 'danger' : 'secondary'}
                    size="sm"
                    onClick={handleVoiceInput}
                    aria-label="Ask by voice"
                    className="min-[400px]:h-9"
                  >
                    {listening ? (
                      <MicOff strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Mic strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={loading || question.trim().length < 2}
                  className="flex-1 min-[400px]:flex-none"
                >
                  <Send strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
                  <span>{loading ? 'Asking...' : 'Ask'}</span>
                </Button>
              </div>
            </form>

            {error && <AlertBanner tone="error" message={error} />}
          </>
        )}
      </div>

      {token && (
        <div className="scrollbar-thin max-h-72 flex-1 divide-y divide-rule overflow-y-auto">
          {history.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-xs text-inkMuted">
                Select a quick prompt above or ask about any player in the match roster.
              </p>
            </div>
          ) : (
            history.map((item, idx) => (
              <div key={`${item.asOfSeq}-${idx}`} className="space-y-2 px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="break-words text-xs font-medium text-inkMuted">&ldquo;{item.question}&rdquo;</p>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={item.grounded ? 'live' : 'amber'}>
                      {item.grounded ? 'Verified' : 'Not enough data'}
                    </Badge>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() => speakAnswer(item.answer)}
                        aria-label="Read answer aloud"
                        className="inline-flex min-h-10 items-center gap-1 rounded-md border border-rule bg-paper px-2 py-1 text-[11px] font-medium text-inkMuted transition-colors hover:border-pavilion hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:min-h-0 sm:py-0.5"
                      >
                        <Volume2 strokeWidth={1.5} className="h-3.5 w-3.5" aria-hidden="true" />
                        Listen
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm font-medium leading-relaxed text-ink">{item.answer}</p>
                {item.grounded && item.data && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {Object.entries(item.data)
                      .filter(([, v]) => typeof v !== 'object' || v === null)
                      .slice(0, 6)
                      .map(([k, v]) => (
                        <span
                          key={k}
                          className="telemetry-num rounded-full bg-recessed px-2 py-0.5 font-mono text-[10px] font-medium text-ink"
                        >
                          {k}: <strong>{String(v)}</strong>
                        </span>
                      ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
