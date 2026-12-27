'use client';

import { LogIn, Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertBanner, Button, buttonStyles, cn } from '../../components/ui/primitives';
import { apiClient, ApiError, type ChatMessageDto } from '../../lib/api-client';

const MAX_CHAT_CHARS = 500;

export function FanChatPanel({
  matchId,
  token,
  currentUserId,
  messages,
  onMessageAccepted,
}: {
  matchId: string;
  token: string | null;
  currentUserId: string | null;
  messages: ChatMessageDto[];
  onMessageAccepted: (msg: ChatMessageDto) => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{
    tone: 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || sending || cooldownSeconds > 0) return;

    const trimmed = text.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_CHAT_CHARS) {
      setErrorBanner({
        tone: 'error',
        title: 'Message too long',
        message: `Messages must be ${MAX_CHAT_CHARS} characters or fewer.`,
      });
      return;
    }

    setSending(true);
    setErrorBanner(null);

    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    try {
      const saved = await apiClient.sendChatMessage(matchId, token, trimmed, idempotencyKey);
      onMessageAccepted(saved);
      setText('');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.statusCode === 422) {
          setErrorBanner({
            tone: 'error',
            title: 'Moderation blocked',
            message: err.message || 'Message violates community guidelines',
          });
        } else if (err.statusCode === 429) {
          const wait = err.retryAfterSeconds ?? 10;
          setCooldownSeconds(wait);
          setErrorBanner({
            tone: 'warning',
            title: 'Rate limit reached (max 5 messages / 10s)',
            message: `Please wait ${wait}s before sending another message.`,
          });
        } else if (err.statusCode === 503) {
          setErrorBanner({
            tone: 'warning',
            title: 'Moderation temporarily unavailable',
            message: 'Chat moderation service is unavailable. Your message was not sent.',
          });
        } else {
          setErrorBanner({
            tone: 'error',
            title: 'Could not send message',
            message: err.message,
          });
        }
      } else {
        setErrorBanner({
          tone: 'error',
          title: 'Network error',
          message: 'Unable to send chat message right now.',
        });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="border-b border-rule px-4 py-3">
        <h2 className="font-display text-base font-semibold tracking-tight text-ink">Fan chat</h2>
        <p className="text-[11px] text-inkMuted">Messages are moderated before they appear.</p>
      </div>

      <div
        className="scrollbar-thin max-h-80 min-h-[240px] flex-1 divide-y divide-rule overflow-y-auto"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm text-inkMuted">
              No messages yet — start cheering for your team.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = currentUserId !== null && msg.userId === currentUserId;
            return (
              <div
                key={msg.id}
                className={cn('px-4 py-2.5', isOwn ? 'bg-recessed' : 'bg-panel')}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-semibold text-ink">
                    {msg.userName}
                    {isOwn ? (
                      <span className="ml-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-pavilion">
                        You
                      </span>
                    ) : null}
                  </span>
                  <span className="telemetry-num shrink-0 font-mono text-[10px] text-inkMuted">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-sm leading-relaxed text-ink">{msg.text}</p>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      <div className="space-y-2.5 border-t border-rule bg-paper p-3.5">
        {errorBanner && (
          <AlertBanner
            tone={errorBanner.tone}
            title={errorBanner.title}
            message={
              cooldownSeconds > 0
                ? `Cooldown active — you can send again in ${cooldownSeconds}s.`
                : errorBanner.message
            }
          />
        )}

        {!token ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rule bg-panel px-3 py-2 text-xs text-inkMuted">
            <span className="min-w-0">Sign in to join the live fan chat.</span>
            <Link
              href="/login"
              className={buttonStyles({ variant: 'primary', size: 'sm' })}
            >
              <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-1.5">
            <div className="flex flex-col gap-2 min-[400px]:flex-row">
              <label htmlFor="fan-chat-input" className="sr-only">
                Chat message
              </label>
              <input
                id="fan-chat-input"
                type="text"
                maxLength={MAX_CHAT_CHARS}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write a message..."
                disabled={sending || cooldownSeconds > 0}
                className="min-w-0 flex-1 rounded-md border border-rule bg-panel px-3 py-2 text-base text-ink placeholder:text-inkMuted transition-colors hover:border-pavilion/50 focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25 disabled:opacity-50 sm:text-sm"
              />
              <Button
                type="submit"
                disabled={sending || cooldownSeconds > 0 || text.trim().length === 0}
                aria-label="Send chat message"
                className="w-full min-[400px]:w-auto"
              >
                {cooldownSeconds > 0 ? (
                  <span className="telemetry-num font-mono">{cooldownSeconds}s</span>
                ) : (
                  <>
                    <Send strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </>
                )}
              </Button>
            </div>
            <div className="telemetry-num flex justify-end font-mono text-[10px] text-inkMuted">
              {text.length}/{MAX_CHAT_CHARS}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
