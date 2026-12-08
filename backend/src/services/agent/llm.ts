/**
 * Client de LLM genérico, compatível com a API Chat Completions (OpenAI / Azure OpenAI / gateways).
 * O provedor NÃO está definido no projeto: tudo vem do .env. Sem LLM_BASE_URL o chat responde
 * apenas aos comandos rápidos.
 *
 *  LLM_BASE_URL     ex.: https://<recurso>.openai.azure.com/openai/deployments/<deployment>   (Azure)
 *                        https://<gateway>/v1                                                 (OpenAI-compatível)
 *  LLM_API_KEY      chave
 *  LLM_MODEL        nome do modelo (ignorado no Azure, que usa o deployment da URL)
 *  LLM_API_VERSION  só Azure (ex.: 2024-10-21). Quando preenchido, usa header `api-key`.
 *
 * Também aceita as variáveis no padrão do Azure OpenAI:
 *  AZURE_OPENAI_ENDPOINT=https://<recurso>.openai.azure.com/   AZURE_OPENAI_API_KEY=<chave>
 *  AZURE_OPENAI_MODEL=<deployment>                            AZURE_OPENAI_API_VERSION=<versão>
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

const env = (k: string) => (process.env[k] ?? '').trim();

function llmConfig() {
  const key = env('LLM_API_KEY') || env('AZURE_OPENAI_API_KEY');
  const apiVersion = env('LLM_API_VERSION') || env('AZURE_OPENAI_API_VERSION');
  const model = env('LLM_MODEL') || env('AZURE_OPENAI_MODEL') || env('AZURE_OPENAI_DEPLOYMENT');
  let base = env('LLM_BASE_URL').replace(/\/+$/, '');
  const azure = env('AZURE_OPENAI_ENDPOINT');
  if (!base && azure) {
    const root = azure.replace(/\/+$/, '');
    // Endpoint pode vir só com o recurso ou já com /openai/deployments/<nome>.
    base = /\/openai\/deployments\//.test(root) ? root : model ? `${root}/openai/deployments/${encodeURIComponent(model)}` : '';
  }
  return { base, key, apiVersion, model };
}

export const llmConfigured = () => {
  const c = llmConfig();
  return Boolean(c.base && c.key);
};

/** Descrição curta do provedor (sem segredos), para /status. */
export const llmLabel = () => {
  const c = llmConfig();
  return c.base ? `${new URL(c.base).host}${c.model ? ` · ${c.model}` : ''}` : '';
};

export async function chatCompletion(messages: ChatMessage[], tools: { name: string; description: string; parameters: unknown }[]) {
  const { base, key, apiVersion, model } = llmConfig();
  const url = `${base}/chat/completions${apiVersion ? `?api-version=${encodeURIComponent(apiVersion)}` : ''}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiVersion) headers['api-key'] = key;
  else headers.Authorization = `Bearer ${key}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(model && !apiVersion ? { model } : {}),
      messages,
      tools: tools.map((t) => ({ type: 'function', function: t })),
      tool_choice: 'auto',
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`LLM ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text) as { choices: { message: ChatMessage; finish_reason: string }[] };
  return data.choices[0].message;
}
