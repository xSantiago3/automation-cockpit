import 'dotenv/config';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();
const stripSlash = (u: string) => u.replace(/\/+$/, '');

export const config = {
  // API_PORT primeiro: ferramentas de dev costumam injetar PORT para o frontend.
  port: Number(env('API_PORT') || env('PORT', '3001')),
  tlsInsecure: env('TLS_INSECURE') === '1',
  snow: {
    url: stripSlash(env('SNOW_URL')),
    token: env('SNOW_TOKEN'),
    user: env('SNOW_USER'),
    password: env('SNOW_PASSWORD'),
    // OAuth client_credentials (Application Registry do ServiceNow).
    clientId: env('SNOW_OAUTH_CLIENT_ID'),
    clientSecret: env('SNOW_OAUTH_CLIENT_SECRET'),
  },
  awx: { url: stripSlash(env('AWX_URL')), token: env('AWX_TOKEN') },
  hcPattern: new RegExp(env('HC_PATTERN', 'healthcheck'), 'i'),
  // Tag que os robôs põem no início da work note: "[<tag>][RPA][<robô>][<detalhe>] texto".
  robotTag: env('ROBOT_NOTE_TAG', 'Automation'),
  // 0 = cockpit só leitura (botão Executar desabilitado).
  launchEnabled: env('AWX_LAUNCH_ENABLED', '1') !== '0',
};

if (config.tlsInsecure) {
  // Certificados de ambientes internos podem ser auto-assinados.
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}
