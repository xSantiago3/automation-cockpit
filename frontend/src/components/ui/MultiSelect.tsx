import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/** Multi-select com busca. Vazio = "todos". */
export function MultiSelect({ options, value, onChange, allLabel, placeholder = 'Buscar…', className }: {
  options: Option[];
  value: string[];
  onChange: (v: string[]) => void;
  allLabel: string;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);
  const filtered = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const label = !value.length ? allLabel : value.length === 1 ? options.find((o) => o.value === value[0])?.label ?? value[0] : `${value.length} selecionados`;
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  const box = (on: boolean) => (
    <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-line')}>
      {on && <Check size={12} />}
    </span>
  );

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 text-left text-sm text-fg hover:border-brand-300"
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={14} className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-64 rounded-xl border border-line bg-card shadow-xl">
          <div className="relative border-b border-line p-2">
            <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="h-8 w-full rounded-md border border-line bg-card pl-7 pr-2 text-sm outline-none focus:border-brand-500" />
          </div>
          <div className="max-h-64 overflow-auto p-1">
            <button type="button" onClick={() => onChange([])} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft">
              {box(!value.length)} {allLabel}
            </button>
            {filtered.map((o) => (
              <button type="button" key={o.value} onClick={() => toggle(o.value)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft">
                {box(value.includes(o.value))}
                <span className="flex-1 truncate">{o.label}</span>
                {o.hint && <span className="text-[11px] text-muted">{o.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
