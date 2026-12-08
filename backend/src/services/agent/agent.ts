import { randomUUID } from 'node:crypto';
import { chatCompletion, llmConfigured, type ChatMessage } from './llm.js';
import { TOOLS, clients, integrationsSummary, listOpenIncidents, runTool } from './tools.js';

export interface Step {
  tool: string;
  args: unknown;
  ok: boolean;
  ms: number;
  error?: string;
}

export interface AgentReply {
  threadId: string;
  answer: string;
  steps: Step[];
  mode: 'llm' | 'command' | 'unavailable';
}

const MAX_STEPS = 8;
const MAX_TOOL_CHARS = 12_000;

const SYSTEM = `Você é o agente de operações do Automation Cockpit. Responda em português do Brasil, de forma objetiva.
Use SEMPRE as ferramentas para obter dados reais (ServiceNow, AWX, Dynatrace) antes de afirmar algo; nunca invente números.
Formate listas e comparações como tabelas markdown. Ao final, inclua "Evidência" (quais ferramentas e filtros usou) e,
quando fizer sentido, "Próximos passos" sugeridos. Data/hora de referência: ${'{now}'} (America/Sao_Paulo).
Se uma integração não estiver configurada, diga isso claramente.`;

/** Threads em memória (somem ao reiniciar o backend). */
const threads = new Map<string, { messages: ChatMessage[]; updated: number }>();
const THREAD_TTL = 6 * 3600_000;

function thread(id?: string) {
  for (const [k, t] of threads) if (Date.now() - t.updated > THREAD_TTL) threads.delete(k);
  const threadId = id && threads.has(id) ? id : randomUUID();
  if (!threads.has(threadId)) {
    threads.set(threadId, {
      messages: [{ role: 'system', content: SYSTEM.replace('{now}', new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })) }],
      updated: Date.now(),
    });
  }
  return { threadId, t: threads.get(threadId)! };
}

const table = (rows: Record<string, unknown>[], cols: string[]) =>
  [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${cols.map((c) => String(r[c] ?? '').replace(/\|/g, '/')).join(' | ')} |`)].join('\n');

export const EXAMPLES = {
  'Incidentes e mudanças': [
    'Quais incidentes críticos ou altos estão abertos agora?',
    'Quais incidentes abertos do cliente [Cliente A]?',
    'Quais mudanças aconteceram nos últimos [7] dias no [Cliente B]?',
  ],
  'Disponibilidade e eficiência': [
    'Qual a disponibilidade dos clientes este mês?',
    'Qual cliente ficou mais tempo indisponível em [outubro]?',
    'Como está o MTTR deste mês comparado ao anterior?',
  ],
  Automações: ['Quais health checks falharam nas últimas [24] horas?', 'Quantas automações rodaram hoje e qual a taxa de sucesso?'],
  Dynatrace: ['Quais problems estão abertos agora?', 'Explique o problem [P-XXXXXX]'],
};

/** Comandos rápidos que funcionam mesmo sem LLM. */
async function command(cmd: string): Promise<{ answer: string; steps: Step[] } | null> {
  const c = cmd.trim().toLowerCase().replace(/^\//, '');
  const timed = async <T>(tool: string, fn: () => Promise<T>) => {
    const t0 = Date.now();
    try {
      const r = await fn();
      return { r, step: { tool, args: {}, ok: true, ms: Date.now() - t0 } as Step };
    } catch (e) {
      return { r: null, step: { tool, args: {}, ok: false, ms: Date.now() - t0, error: (e as Error).message } as Step };
    }
  };
  if (c === 'ajuda' || c === 'help') {
    return {
      answer: `### Como usar\nFaça perguntas em linguagem natural sobre incidentes, mudanças, disponibilidade, MTTR, automações (AWX) e problems (Dynatrace).\n\n**Comandos rápidos** (não precisam de LLM): \`/ajuda\`, \`/exemplos\`, \`/status\`, \`/ferramentas\`, \`/clientes\`, \`/incidentes\`.\n\n${llmConfigured() ? '' : '> ⚠️ O LLM do agente ainda não está configurado (LLM_BASE_URL / LLM_API_KEY no backend/.env). Só os comandos rápidos funcionam.'}`,
      steps: [],
    };
  }
  if (c === 'exemplos') {
    return {
      answer: `### Exemplos de pergunta\nO que está entre \`[colchetes]\` é opcional: troque pelos seus valores.\n\n${Object.entries(EXAMPLES)
        .map(([k, list]) => `**${k}**\n${list.map((q) => `- ${q}`).join('\n')}`)
        .join('\n\n')}`,
      steps: [],
    };
  }
  if (c === 'status') {
    const s = integrationsSummary();
    return {
      answer: `### Status das integrações\n${table(
        [
          { Integração: 'ServiceNow', Status: s.servicenow ? '✅ configurado' : '❌ não configurado' },
          { Integração: 'AWX', Status: s.awx ? '✅ configurado' : '❌ não configurado' },
          { Integração: 'Dynatrace', Status: s.dynatrace ? `✅ tenants: ${s.dynatraceTenants.join(', ')}` : '❌ não configurado' },
          { Integração: 'LLM do agente', Status: llmConfigured() ? '✅ configurado' : '❌ não configurado' },
        ],
        ['Integração', 'Status'],
      )}\n\nPara testar credenciais, veja \`/api/health/integrations\`.`,
      steps: [],
    };
  }
  if (c === 'ferramentas') {
    return { answer: `### Ferramentas do agente (somente leitura)\n${table(TOOLS.map((t) => ({ Ferramenta: `\`${t.name}\``, Descrição: t.description })), ['Ferramenta', 'Descrição'])}`, steps: [] };
  }
  if (c === 'clientes' || c === 'siglas') {
    const { r, step } = await timed('list_clients', clients);
    if (!r) return { answer: `Falha ao listar clientes: ${step.error}`, steps: [step] };
    return { answer: `### Clientes (últimos 12 meses)\n${table(r.map((x) => ({ Cliente: x.cliente, Incidentes: x.incidentes_12m })), ['Cliente', 'Incidentes'])}`, steps: [step] };
  }
  if (c === 'incidentes') {
    const { r, step } = await timed('list_open_incidents', () => listOpenIncidents({ priorityMax: 3, limit: 20 }));
    if (!r) return { answer: `Falha ao listar incidentes: ${step.error}`, steps: [step] };
    return {
      answer: `### Incidentes abertos (prioridade 1 a 3)\nTotal: **${r.total}** (${r.janela}). Mostrando até 20.\n\n${table(r.incidentes, ['numero', 'prioridade', 'cliente', 'descricao', 'grupo', 'aberto_em'])}`,
      steps: [step],
    };
  }
  return null;
}

export async function ask(message: string, threadId?: string): Promise<AgentReply> {
  const { threadId: id, t } = thread(threadId);
  const cmd = await command(message);
  if (cmd) return { threadId: id, ...cmd, mode: 'command' };

  if (!llmConfigured()) {
    return {
      threadId: id,
      mode: 'unavailable',
      steps: [],
      answer: '⚠️ O LLM do agente ainda não está configurado, então só os **comandos rápidos** funcionam (`/ajuda`, `/exemplos`, `/status`, `/ferramentas`, `/clientes`, `/incidentes`).\n\nPara habilitar perguntas livres, preencha `LLM_BASE_URL` e `LLM_API_KEY` (e `LLM_MODEL` / `LLM_API_VERSION` conforme o provedor) no `backend/.env`.',
    };
  }

  t.messages.push({ role: 'user', content: message });
  const steps: Step[] = [];
  for (let i = 0; i < MAX_STEPS; i++) {
    const reply = await chatCompletion(t.messages, TOOLS);
    t.messages.push(reply);
    if (!reply.tool_calls?.length) {
      t.updated = Date.now();
      return { threadId: id, answer: reply.content ?? '', steps, mode: 'llm' };
    }
    for (const call of reply.tool_calls) {
      const t0 = Date.now();
      let args: Record<string, unknown> = {};
      let content: string;
      try {
        args = JSON.parse(call.function.arguments || '{}');
        const out = await runTool(call.function.name, args);
        content = JSON.stringify(out).slice(0, MAX_TOOL_CHARS);
        steps.push({ tool: call.function.name, args, ok: true, ms: Date.now() - t0 });
      } catch (e) {
        content = JSON.stringify({ erro: (e as Error).message });
        steps.push({ tool: call.function.name, args, ok: false, ms: Date.now() - t0, error: (e as Error).message });
      }
      t.messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
  }
  t.updated = Date.now();
  return { threadId: id, answer: 'Atingi o limite de passos de investigação sem concluir. Tente uma pergunta mais específica.', steps, mode: 'llm' };
}

export function resetThread(id: string) {
  threads.delete(id);
}
