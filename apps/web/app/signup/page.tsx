'use client';

import { CheckCircle2, Eye, EyeOff, Lock, Mail, User, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AlertBanner, Button, Card, Input } from '../../components/ui/primitives';
import { useAuth } from '../../features/auth/auth-context';
import { AuthWorkflowIllustration } from '../../features/auth/auth-workflow-illustration';
import { ApiError } from '../../lib/api-client';

export default function SignupPage() {
  const router = useRouter();
  const { signup } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasMinLength = password.length >= 8;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    if (!trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      await signup(trimmedName, trimmedEmail, password);
      router.push('/');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to create your account right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl py-4 sm:py-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left column: SaaS onboarding workflow rail */}
        <div className="order-2 lg:order-1 lg:col-span-6">
          <AuthWorkflowIllustration mode="signup" />
        </div>

        {/* Right column: Crisp light SaaS registration card */}
        <div className="order-1 flex lg:order-2 lg:col-span-6">
          <Card className="flex w-full flex-col justify-center p-6 sm:p-8">
            <div className="border-b border-rule pb-5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
                Fan Registration
              </span>
              <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
                Create your Krikbuzz account
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-inkMuted">
                Compete on the live over-prediction leaderboard and join moderated match chat.
              </p>
            </div>

            {error && (
              <div className="mt-4">
                <AlertBanner tone="error" message={error} />
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="signup-name" className="block text-xs font-semibold text-ink">
                  Display name
                </label>
                <div className="mt-1.5">
                  <Input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    leadingIcon={<User strokeWidth={1.5} className="h-4 w-4" />}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="signup-email" className="block text-xs font-semibold text-ink">
                  Email address
                </label>
                <div className="mt-1.5">
                  <Input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aarav@example.com"
                    leadingIcon={<Mail strokeWidth={1.5} className="h-4 w-4" />}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="signup-password" className="block text-xs font-semibold text-ink">
                  Password
                </label>
                <div className="mt-1.5">
                  <Input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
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
                <p
                  className={`mt-1.5 flex items-center gap-1.5 text-xs transition-colors ${
                    hasMinLength ? 'text-pavilion' : 'text-inkMuted'
                  }`}
                >
                  <CheckCircle2
                    strokeWidth={1.75}
                    className={`h-3.5 w-3.5 ${hasMinLength ? 'text-pavilion' : 'text-inkMuted/50'}`}
                    aria-hidden="true"
                  />
                  <span>At least 8 characters</span>
                </p>
              </div>

              <div className="pt-1">
                <Button type="submit" loading={submitting} className="h-10 w-full">
                  {!submitting && (
                    <UserPlus strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{submitting ? 'Creating account...' : 'Create account'}</span>
                </Button>
              </div>
            </form>

            <p className="mt-6 border-t border-rule pt-5 text-center text-xs text-inkMuted">
              Already have an account?{' '}
              <Link
                href="/login"
                className="font-semibold text-ink underline decoration-rule underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
              >
                Sign in
              </Link>
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
