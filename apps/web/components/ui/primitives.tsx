'use client';

import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import Link from 'next/link';
import {
  forwardRef,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

export function buttonStyles({
  variant = 'primary',
  size = 'md',
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-action text-onAccent border border-action font-semibold hover:bg-actionHover disabled:opacity-45',
    secondary:
      'bg-panel text-ink border border-rule font-medium hover:bg-recessed disabled:opacity-45',
    outline:
      'bg-transparent text-ink border border-rule font-medium hover:border-pavilion hover:bg-recessed disabled:opacity-45',
    danger:
      'bg-wicket text-onAccent border border-wicket font-semibold hover:bg-wicketHover disabled:opacity-45',
    ghost:
      'bg-transparent text-inkMuted border border-transparent font-medium hover:bg-recessed hover:text-ink disabled:opacity-40',
  };
  const sizes: Record<ButtonSize, string> = {
    sm: 'h-8 px-2.5 text-xs',
    md: 'h-9 px-3.5 text-sm',
  };

  return cn(
    'inline-flex items-center justify-center gap-1.5 rounded-md transition-colors duration-150 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:cursor-not-allowed disabled:active:translate-y-0',
    variants[variant],
    sizes[size],
    className,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonStyles({ variant, size, className })}
      {...props}
    >
      {loading && (
        <Loader2
          strokeWidth={2}
          className="h-3.5 w-3.5 animate-spin shrink-0"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  leadingIcon?: ReactNode;
  trailingSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { leadingIcon, trailingSlot, className, ...props },
  ref,
) {
  return (
    <div className="relative">
      {leadingIcon && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-inkMuted"
        >
          {leadingIcon}
        </span>
      )}
      <input
        ref={ref}
        className={cn(
          'h-10 w-full rounded-md border border-rule bg-panel text-base text-ink placeholder:text-inkMuted transition-colors hover:border-pavilion/50 focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25 disabled:cursor-not-allowed disabled:bg-recessed/50 disabled:opacity-60 aria-[invalid=true]:border-wicket aria-[invalid=true]:focus:ring-wicket/25 sm:text-sm',
          leadingIcon ? 'pl-9' : 'px-3',
          trailingSlot ? 'pr-10' : 'pr-3',
          className,
        )}
        {...props}
      />
      {trailingSlot && (
        <span className="absolute right-2.5 top-1/2 -translate-y-1/2">{trailingSlot}</span>
      )}
    </div>
  );
});

interface BadgeProps {
  children: ReactNode;
  tone?: 'neutral' | 'live' | 'emerald' | 'blue' | 'amber' | 'red';
  className?: string;
}

export function Badge({ children, tone = 'neutral', className }: BadgeProps) {
  const tones = {
    neutral: 'bg-recessed text-inkMuted border-rule',
    live: 'bg-action text-onAccent border-action',
    emerald: 'bg-successSoft text-successInk border-successBorder',
    blue: 'bg-infoSoft text-infoInk border-infoBorder',
    amber: 'bg-warningSoft text-warningInk border-warningBorder',
    red: 'bg-dangerSoft text-dangerInk border-dangerBorder',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] leading-tight',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-lg border border-rule bg-panel shadow-sm', className)}>
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('rounded bg-recessed', className)}
    />
  );
}

export function EmptyState({
  kicker,
  title,
  description,
  action,
  className,
}: {
  kicker?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-6 py-8 text-center', className)}>
      {kicker && (
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
          {kicker}
        </p>
      )}
      <p className={cn('text-sm font-semibold text-ink', kicker && 'mt-1')}>{title}</p>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-inkMuted">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function PageHeader({
  breadcrumbs,
  kicker,
  title,
  description,
  actions,
  headingId,
}: {
  breadcrumbs?: ReadonlyArray<BreadcrumbItem>;
  kicker?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  headingId?: string;
}) {
  return (
    <div className="border-b border-rule pb-4">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-xs text-inkMuted">
          {breadcrumbs.map((crumb, idx) => (
            <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1">
              {idx > 0 && (
                <ChevronRight
                  strokeWidth={1.5}
                  className="h-3.5 w-3.5 text-inkMuted/60"
                  aria-hidden="true"
                />
              )}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className="font-medium transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="font-medium text-ink">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {kicker && (
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
              {kicker}
            </p>
          )}
          <h1
            id={headingId}
            className={cn(
              'font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl',
              kicker && 'mt-0.5',
            )}
          >
            {title}
          </h1>
          {description && (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-inkMuted">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  message,
  action,
  role = 'alert',
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  message: string;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  const styles = {
    info: 'border-rule border-l-extra bg-infoSoft text-ink',
    warning: 'border-rule border-l-gold bg-warningSoft text-ink',
    error: 'border-rule border-l-wicket bg-dangerSoft text-ink',
    success: 'border-rule border-l-boundary bg-successSoft text-ink',
  };

  const iconColors = {
    info: 'text-infoInk',
    warning: 'text-gold',
    error: 'text-dangerInk',
    success: 'text-successInk',
  };

  const Icon =
    tone === 'error'
      ? ShieldAlert
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'success'
          ? CheckCircle2
          : Info;

  return (
    <div
      role={role}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-md border border-l-[3px] px-3.5 py-2.5 text-sm',
        styles[tone],
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon
          strokeWidth={1.5}
          aria-hidden="true"
          className={cn('mt-0.5 h-4 w-4 shrink-0', iconColors[tone])}
        />
        <div>
          {title && <p className="text-xs font-semibold text-ink sm:text-sm">{title}</p>}
          <p className="text-xs leading-relaxed text-inkMuted sm:text-sm">{message}</p>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface TabDefinition<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
  badge?: string | number;
  icon?: ReactNode;
}

export function Tabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
  idPrefix,
  variant = 'underline',
}: {
  tabs: ReadonlyArray<TabDefinition<T>>;
  activeTab: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  idPrefix: string;
  variant?: 'underline' | 'pills';
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = tabs[nextIndex];
      if (target) {
        onChange(target.id);
        tabRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'scrollbar-thin flex overflow-x-auto bg-panel',
        variant === 'pills' ? 'gap-1 border-b border-rule px-3 py-2' : 'border-b border-rule',
      )}
    >
      {tabs.map((tab, index) => {
        const selected = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={`${idPrefix}-tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              'relative flex shrink-0 items-center gap-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion',
              variant === 'pills'
                ? cn(
                    'min-h-10 rounded-md px-3 py-2 focus-visible:ring-offset-1 focus-visible:ring-offset-paper sm:min-h-0 sm:py-1.5',
                    selected
                      ? 'bg-selected text-pavilion'
                      : 'text-inkMuted hover:bg-recessed hover:text-ink',
                  )
                : cn(
                    '-mb-px min-h-11 border-b-2 px-3 py-2.5 focus-visible:ring-inset sm:min-h-0',
                    selected
                      ? 'border-pavilion text-pavilion'
                      : 'border-transparent text-inkMuted hover:text-ink',
                  ),
            )}
          >
            {tab.icon && (
              <span className="hidden shrink-0 sm:inline-flex" aria-hidden="true">
                {tab.icon}
              </span>
            )}
            <span className={tab.shortLabel ? 'sm:hidden' : undefined}>
              {tab.shortLabel ?? tab.label}
            </span>
            {tab.shortLabel ? <span className="hidden sm:inline">{tab.label}</span> : null}
            {tab.badge !== undefined && (
              <span
                className={cn(
                  'telemetry-num rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none',
                  selected
                    ? 'bg-panel text-pavilion'
                    : 'bg-paper text-inkMuted',
                )}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
