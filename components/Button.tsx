import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'quiet' | 'danger';
  size?: 'default' | 'small';
  loading?: boolean;
  children: ReactNode;
};

/** Shared button primitive for controls that need consistent Qlipzagram states. */
export function Button({
  variant = 'primary',
  size = 'default',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const classes = [
    variant === 'quiet' ? 'text-button' : 'button',
    variant === 'outline' && 'button-outline',
    variant === 'danger' && 'button-danger',
    size === 'small' && 'button-small',
    className,
  ].filter(Boolean).join(' ');

  return (
    <button {...props} className={classes} disabled={disabled || loading} aria-busy={loading || undefined}>
      {loading && <span className="button-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
