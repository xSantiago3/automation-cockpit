import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Bot, CheckCircle2, ChevronDown, Copy, RotateCcw, Send, XCircle, AlertTriangle } from 'lucide-react';
import { Button, Card } from '../components/ui';
import { Markdown } from '../components/Markdown';
import { api, apiPost, cn } from '../lib/utils';

interface Step {
  tool: string;
  args: unknown;
  ok: boolean;
  ms: number;
  error?: string;
}
interface Reply {
  threadId: string;
  answer: string;
  steps: Step[];
  mode: 'llm' | 'command' | 'unavailable';
}
interface Msg {
  role: 'user' | 'assistant';
  text: string;
  steps?: Step[];
  error?: boolean;
}

const QUICK = [
  { label: 'Ajuda', cmd: '/ajuda' },
  { label: 'Exemplos', cmd: '/exemplos' },
  { label: 'Status', cmd: '/status' },
  { label: 'Ferramentas', cmd: '/ferramentas' },
  { label: 'Clientes', cmd: '/clientes' },
  { label: 'Incidentes', cmd: '/incidentes' },
];

const KEY = 'cockpit:agent-thread';

export function AgentChatPage() {
  const info = useQuery({ queryKey: ['agent-info'], queryFn: () => api<{ llmConfigured: boolean }>('/api/agent/info') });
  const [threadId, setThreadId] = useState<string | undefined>(() => sessionStorage.getItem(KEY) ?? undefined);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const send = useMutation({
    mutationFn: (message: string) => apiPost<Reply>('/api/agent/chat', { message, threadId }),
    onSuccess: (r) => {
      setThreadId(r.threadId);
      sessionStorage.setItem(KEY, r.threadId);
      setMsgs((m) => [...m, { role: 'assistant', text: r.answer, steps: r.steps }]);
    },
    onError: (e) => setMsgs((m) => [...m, { role: 'assistant', text: `Falha ao consultar o agente: ${(e as Error).message}`, error: true }]),
  });

  useEffect(() => {
    // Bloco: scrollIntoView pode devolver Promise e o efeito não pode retornar nada além de cleanup.
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, send.isPending]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || send.isPending) return;
    setMsgs((m) => [...m, { role: 'user', text: t }]);
    setInput('');
    send.mutate(t);
  };

  const reset = () => {
    if (import.meta.env.MODE !== 'lab' && threadId) fetch(`/api/agent/chat/${threadId}`, { method: 'DELETE' }).catch(() => {});
    sessionStorage.removeItem(KEY);
    setThreadId(undefined);
    setMsgs([]);
  };

  const lastUser = [...msgs].reverse().find((m) => m.role === 'user')?.text;

  return (
    <div className="flex h-full min-h-[600px] flex-col gap-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-mono">Thread: {threadId ?? 'nova'}</span>
        <Button variant="outline" onClick={reset}>
          <RotateCcw size={14} /> Nova conversa
        </Button>
      </div>

      {import.meta.env.MODE === 'lab' ? <p className="rounded-lg bg-soft px-4 py-3 text-sm text-muted">Consulta local com dados fictícios. Use os comandos rápidos ou pergunte sobre um serviço do grafo, como Redis.</p> : info.data && !info.data.llmConfigured && (
        <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" />
          <span>
            O LLM do agente ainda não está configurado. Os <b>comandos rápidos</b> abaixo já funcionam com dados reais; perguntas livres serão liberadas quando
            <code className="mx-1 rounded bg-soft px-1">LLM_BASE_URL</code>e<code className="mx-1 rounded bg-soft px-1">LLM_API_KEY</code>forem preenchidos no backend.
          </span>
        </div>
      )}

      <Card className="flex-1 space-y-4 overflow-auto p-5">
        {!msgs.length && (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-16 text-center text-muted">
            <Bot size={40} className="text-brand-500" />
            <div className="font-semibold text-fg">Agente Conversacional</div>
            <p className="max-w-md text-sm">Pergunte sobre incidentes, mudanças, disponibilidade, MTTR, automações do AWX e problems do Dynatrace. Comece por um comando rápido.</p>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[75%] rounded-2xl rounded-br-sm bg-brand-500 px-4 py-2 text-sm text-white">{m.text}</div>
            </div>
          ) : (
            <div key={i} className="flex gap-3">
              <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-soft dark:text-brand-300">
                <Bot size={16} />
              </span>
              <div className={cn('min-w-0 flex-1 rounded-xl border p-4', m.error ? 'border-bad/30 bg-bad/5' : 'border-line bg-card')}>
                <Markdown text={m.text} />
                {m.steps && m.steps.length > 0 && <Steps steps={m.steps} />}
                <div className="mt-3 flex justify-end gap-2 text-xs text-muted">
                  <button className="flex items-center gap-1 hover:text-brand-600" onClick={() => navigator.clipboard.writeText(m.text)}>
                    <Copy size={12} /> Copiar resposta
                  </button>
                  {lastUser && i === msgs.length - 1 && (
                    <button className="flex items-center gap-1 hover:text-brand-600" onClick={() => submit(lastUser)}>
                      <RotateCcw size={12} /> Perguntar de novo
                    </button>
                  )}
                </div>
              </div>
            </div>
          ),
        )}
        {send.isPending && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Bot size={16} className="animate-pulse text-brand-500" /> Investigando…
          </div>
        )}
        <div ref={endRef} />
      </Card>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="self-center text-muted">Comandos rápidos:</span>
          {QUICK.map((q) => (
            <button key={q.cmd} onClick={() => submit(q.cmd)} className="rounded-md border border-line bg-card px-2 py-1 hover:border-brand-300 hover:text-brand-600">
              {q.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            rows={2}
            placeholder="Digite sua pergunta… (Enter para enviar, Shift+Enter para nova linha)"
            className="flex-1 resize-none rounded-lg border border-line bg-card p-3 text-sm text-fg outline-none focus:border-brand-500"
          />
          <Button onClick={() => submit(input)} disabled={!input.trim() || send.isPending} className="self-end">
            <Send size={16} />
          </Button>
        </div>
      </div>
    </div>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-line pt-2 text-xs text-muted">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 hover:text-brand-600">
        <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} />
        ver {steps.length} passo(s) da investigação
      </button>
      {open && (
        <ul className="mt-2 space-y-1">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-2">
              {s.ok ? <CheckCircle2 size={12} className="mt-0.5 text-ok" /> : <XCircle size={12} className="mt-0.5 text-bad" />}
              <span className="font-mono">{s.tool}</span>
              <span className="truncate">{JSON.stringify(s.args)}</span>
              <span className="ml-auto shrink-0">{s.ms} ms</span>
              {s.error && <span className="text-bad">{s.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
