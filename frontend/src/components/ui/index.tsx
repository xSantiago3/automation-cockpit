import { useEffect, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('rounded-xl border border-line bg-card shadow-sm', className)}>{children}</div>;
}

type Variant = 'primary' | 'outline' | 'ghost';

export function Button({ variant = 'primary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand-500 text-white hover:bg-brand-600',
        variant === 'outline' && 'border border-line bg-card text-fg hover:border-brand-300 hover:text-brand-600',
        variant === 'ghost' && 'text-fg hover:bg-soft',
        className,
      )}
    />
  );
}

export function Chip({ active, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...props}
      className={cn(
        'rounded-lg px-3 py-1.5 text-sm transition-colors',
        active ? 'bg-brand-500 text-white' : 'border border-line bg-card hover:border-brand-300 hover:text-brand-600',
        className,
      )}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      {children}
    </label>
  );
}

const inputCls = 'h-9 rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 dark:focus:ring-brand-900';

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(inputCls, className)} />;
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, className)} />;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  successful: { label: 'Sucesso', cls: 'bg-ok/10 text-ok border-ok/30' },
  failed: { label: 'Falha', cls: 'bg-bad/10 text-bad border-bad/30' },
  error: { label: 'Erro', cls: 'bg-bad/10 text-bad border-bad/30' },
  canceled: { label: 'Cancelado', cls: 'bg-soft text-muted border-line' },
  running: { label: 'Em Execução', cls: 'bg-warn/10 text-warn border-warn/30' },
  pending: { label: 'Pendente', cls: 'bg-warn/10 text-warn border-warn/30' },
  waiting: { label: 'Aguardando', cls: 'bg-warn/10 text-warn border-warn/30' },
  new: { label: 'Novo', cls: 'bg-soft text-muted border-line' },
};

export function StatusBadge({ status, raw }: { status: string; raw?: boolean }) {
  const s = STATUS[status] ?? { label: status, cls: 'bg-soft text-muted border-line' };
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium', s.cls)}>
      {status === 'running' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warn" />}
      {raw ? status : s.label}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs text-brand-600 dark:bg-soft dark:text-brand-300">{children}</span>;
}

export function Modal({ open, onClose, title, subtitle, icon, children, footer, wide }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <div
        className={cn('flex max-h-[90vh] w-full flex-col rounded-xl bg-card shadow-2xl', wide ? 'max-w-6xl' : 'max-w-2xl')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line p-5">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              {icon}
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-muted hover:bg-soft hover:text-fg">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line p-4">{footer}</div>}
      </div>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div className="rounded-lg border border-bad/30 bg-bad/10 p-4 text-sm text-bad">
      Falha ao carregar dados: {(error as Error)?.message ?? String(error)}
    </div>
  );
}
