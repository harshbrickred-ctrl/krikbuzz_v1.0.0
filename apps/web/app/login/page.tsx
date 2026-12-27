'use client';

import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  Send,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, Input } from '../../components/ui/primitives';
import { useAuth } from '../../features/auth/auth-context';
import {
  AuthWorkflowIllustration,
  type AuthScreenMode,
} from '../../features/auth/auth-workflow-illustration';
import { apiClient, ApiError } from '../../lib/api-client';

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();

  const [mode, setMode] = useState<AuthScreenMode>('signin');

  // Shared & Sign-in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot / Reset state
  const [resetCode, setResetCode] = useState('');
  const [devResetCode, setDevResetCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Feedback state
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (nextMode: AuthScreenMode, keepSuccess = false) => {
    setError(null);
    if (!keepSuccess) {
      setSuccessMessage(null);
    }
    setMode(nextMode);
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      router.push('/');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.forgotPassword({ email: trimmedEmail });
      setDevResetCode(res.devResetCode ?? null);
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMessage(res.message);
      switchMode('reset', true);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to issue a reset code right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedCode = resetCode.trim();
    if (trimmedCode.length < 6) {
      setError('Please enter the 6-digit recovery code.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter to confirm.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.resetPassword({
        email: email.trim(),
        code: trimmedCode,
        newPassword,
      });
      setPassword('');
      setResetCode('');
      setDevResetCode(null);
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMessage(res.message);
      switchMode('signin', true);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reset your password right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyDevCode = () => {
    if (!devResetCode) return;
    setResetCode(devResetCode);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(devResetCode).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="mx-auto max-w-5xl py-4 sm:py-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left column: SaaS workflow rail */}
        <div className="order-2 lg:order-1 lg:col-span-6">
          <AuthWorkflowIllustration mode={mode} />
        </div>

        {/* Right column: Interactive auth card with view transitions */}
        <div className="order-1 flex lg:order-2 lg:col-span-6">
          <Card className="flex w-full flex-col justify-center p-6 sm:p-8">
            <AnimatePresence mode="wait" initial={false}>
              {mode === 'signin' && (
                <motion.div
                  key="view-signin"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                >
                  <div className="border-b border-rule pb-5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                      Account Access
                    </span>
                    <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
                      Sign in to Krikbuzz Live
                    </h1>
                    <p className="mt-1 text-sm leading-relaxed text-inkMuted">
                      Enter your credentials to join live match commentary, predictions, and fan
                      chat.
                    </p>
                  </div>

                  {successMessage && (
                    <div className="mt-4">
                      <AlertBanner tone="success" message={successMessage} />
                    </div>
                  )}

                  {error && (
                    <div className="mt-4">
                      <AlertBanner tone="error" message={error} />
                    </div>
                  )}

                  <form onSubmit={handleSignIn} className="mt-6 space-y-4" noValidate>
                    <div>
                      <label htmlFor="login-email" className="block text-xs font-semibold text-ink">
                        Email address
                      </label>
                      <div className="mt-1.5">
                        <Input
                          id="login-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="fan@krikbuzz.live"
                          leadingIcon={<Mail strokeWidth={1.5} className="h-4 w-4" />}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-ink"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="inline-flex min-h-10 items-center text-xs font-semibold text-pavilion transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion focus-visible:ring-offset-1 sm:min-h-0"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="mt-1.5">
                        <Input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          leadingIcon={<Lock strokeWidth={1.5} className="h-4 w-4" />}
                          trailingSlot={
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              className="inline-flex h-10 w-10 items-center justify-center rounded text-inkMuted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:h-auto sm:w-auto sm:p-1"
                            >
                              {showPassword ? (
                                <EyeOff strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Eye strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          }
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <Button type="submit" loading={submitting} className="h-10 w-full">
                        {!submitting && (
                          <LogIn strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
                      </Button>
                    </div>
                  </form>

                  <p className="mt-6 border-t border-rule pt-5 text-center text-xs text-inkMuted">
                    New to Krikbuzz Live?{' '}
                    <Link
                      href="/signup"
                      className="font-semibold text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
                    >
                      Create a fan account
                    </Link>
                  </p>
                </motion.div>
              )}

              {mode === 'forgot' && (
                <motion.div
                  key="view-forgot"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                >
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-inkMuted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
                  >
                    <ArrowLeft strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Back to sign in</span>
                  </button>

                  <div className="mt-4 border-b border-rule pb-5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                      Step 1 of 2 · Recovery
                    </span>
                    <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
                      Forgot your password?
                    </h1>
                    <p className="mt-1 text-sm leading-relaxed text-inkMuted">
                      Enter the email associated with your account and we&apos;ll issue a single-use
                      6-digit reset code valid for 15 minutes.
                    </p>
                  </div>

                  {error && (
                    <div className="mt-4">
                      <AlertBanner tone="error" message={error} />
                    </div>
                  )}

                  <form onSubmit={handleRequestReset} className="mt-6 space-y-4" noValidate>
                    <div>
                      <label
                        htmlFor="forgot-email"
                        className="block text-xs font-semibold text-ink"
                      >
                        Account email address
                      </label>
                      <div className="mt-1.5">
                        <Input
                          id="forgot-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="fan@krikbuzz.live"
                          leadingIcon={<Mail strokeWidth={1.5} className="h-4 w-4" />}
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <Button type="submit" loading={submitting} className="h-10 w-full">
                        {!submitting && (
                          <Send strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{submitting ? 'Issuing code...' : 'Send 6-digit reset code'}</span>
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}

              {mode === 'reset' && (
                <motion.div
                  key="view-reset"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                >
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-inkMuted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
                  >
                    <ArrowLeft strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Request a new code</span>
                  </button>

                  <div className="mt-4 border-b border-rule pb-5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                      Step 2 of 2 · Verification
                    </span>
                    <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
                      Set a new password
                    </h1>
                    <p className="mt-1 text-sm leading-relaxed text-inkMuted">
                      Verify the 6-digit code issued for{' '}
                      <span className="break-all font-medium text-ink">{email.trim()}</span>.
                    </p>
                  </div>

                  {successMessage && (
                    <div className="mt-4">
                      <AlertBanner tone="info" message={successMessage} />
                    </div>
                  )}

                  {devResetCode && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-successBorder bg-successSoft px-3.5 py-2.5">
                      <div>
                        <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-successInk">
                          Dev Reset Code
                        </span>
                        <span className="font-mono text-base font-bold tracking-[0.2em] text-ink telemetry-num">
                          {devResetCode}
                        </span>
                      </div>
                      <Button variant="secondary" size="sm" onClick={handleCopyDevCode}>
                        {copiedCode ? (
                          <>
                            <Check strokeWidth={1.75} className="h-3.5 w-3.5 text-pavilion" />
                            <span>Filled</span>
                          </>
                        ) : (
                          <>
                            <Copy strokeWidth={1.5} className="h-3.5 w-3.5" />
                            <span>Use code</span>
                          </>
                        )}
                      </Button>
                    </div>
                  )}

                  {error && (
                    <div className="mt-4">
                      <AlertBanner tone="error" message={error} />
                    </div>
                  )}

                  <form onSubmit={handleResetPassword} className="mt-5 space-y-4" noValidate>
                    <div>
                      <label htmlFor="reset-code" className="block text-xs font-semibold text-ink">
                        6-digit reset code
                      </label>
                      <div className="mt-1.5">
                        <Input
                          id="reset-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          leadingIcon={<KeyRound strokeWidth={1.5} className="h-4 w-4" />}
                          className="font-mono tracking-[0.25em] telemetry-num"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-new-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        New password
                      </label>
                      <div className="mt-1.5">
                        <Input
                          id="reset-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="At least 8 characters"
                          leadingIcon={<Lock strokeWidth={1.5} className="h-4 w-4" />}
                          trailingSlot={
                            <button
                              type="button"
                              onClick={() => setShowNewPassword((prev) => !prev)}
                              aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                              className="inline-flex h-10 w-10 items-center justify-center rounded text-inkMuted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:h-auto sm:w-auto sm:p-1"
                            >
                              {showNewPassword ? (
                                <EyeOff strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Eye strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        Confirm new password
                      </label>
                      <div className="mt-1.5">
                        <Input
                          id="reset-confirm-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your new password"
                          leadingIcon={<Lock strokeWidth={1.5} className="h-4 w-4" />}
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <Button type="submit" loading={submitting} className="h-10 w-full">
                        {!submitting && (
                          <Check strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{submitting ? 'Updating password...' : 'Update password'}</span>
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </Card>
        </div>
      </div>
    </div>
  );
}
