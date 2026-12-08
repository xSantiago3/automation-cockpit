import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Card } from './ui';

const VARS = {
  s1: '--color-series-1',
  s2: '--color-series-2',
  ok: '--color-ok',
  bad: '--color-bad',
  grid: '--color-grid',
  muted: '--color-muted',
  card: '--color-card',
  fg: '--color-fg',
  line: '--color-line',
  soft: '--color-soft',
  st1: '--color-stage-1',
  st2: '--color-stage-2',
  st3: '--color-stage-3',
  st4: '--color-stage-4',
  st5: '--color-stage-5',
  st6: '--color-stage-6',
} as const;
type Palette = Record<keyof typeof VARS, string>;

function read(): Palette {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, cs.getPropertyValue(v).trim() || '#888'])) as Palette;
}

/**
 * Cores do tema resolvidas para hex. Atributos SVG (stroke/fill) não resolvem var(--x),
 * então o Recharts precisa do valor final. Recalcula quando o tema claro/escuro muda.
 */
export function useChartColors() {
  // Lê a cada render (barato) e força re-render quando a classe do <html> muda.
  const [, bump] = useState(0);
  useEffect(() => {
    const obs = new MutationObserver(() => bump((n) => n + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  const c = read();
  const key = Object.values(c).join();
  return useMemo(
    () => ({
      ...c,
      axis: { stroke: c.grid, tick: { fill: c.muted, fontSize: 11 }, tickLine: false, axisLine: { stroke: c.grid } },
      tooltip: {
        contentStyle: { background: c.card, border: `1px solid ${c.line}`, borderRadius: 8, fontSize: 12, color: c.fg },
        labelStyle: { color: c.fg, fontWeight: 600 },
        itemStyle: { color: c.fg },
        cursor: { fill: c.soft, opacity: 0.6 },
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
}

export function ChartCard({ title, subtitle, info, actions, children }: { title: string; subtitle?: string; info?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {info && (
            <span title={info}>
              <Info size={16} className="text-muted" />
            </span>
          )}
        </div>
      </div>
      {children}
    </Card>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap justify-end gap-4 text-xs text-muted">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          {i.dashed ? <i className="w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} /> : <i className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />}
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Minutos -> "2h 31min" (para eixos/tooltip). */
export function hm(min: number | null | undefined) {
  if (min == null) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${m}min` : `${m}min`;
}
