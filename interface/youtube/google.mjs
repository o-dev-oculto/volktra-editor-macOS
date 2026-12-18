// Módulo YouTube — cliente das APIs oficiais do Google (só googleapis.com, via fetch).
// YouTube Data API v3 e YouTube Analytics API. Nada de scraping, InnerTube (youtubei/v1) ou WebView.
// Toda chamada da Data API: confere a cota ANTES, anota no quota_ledger DEPOIS e traduz o erro pelo `reason`.

export const DATA_API = 'https://www.googleapis.com/youtube/v3';
export const ANALYTICS_API = 'https://youtubeanalytics.googleapis.com/v2';

export class ErroGoogle extends Error {
  constructor(motivo, mensagem, status = 0, extra = {}) {
    super(mensagem); this.codigo = motivo; this.status = status; Object.assign(this, extra);
  }
}

const MENSAGENS = {
  quotaExceeded: 'A cota diária do seu projeto do Google acabou. Ela renova à meia-noite do Pacífico.',
  dailyLimitExceeded: 'A cota diária do seu projeto do Google acabou. Ela renova à meia-noite do Pacífico.',
  rateLimitExceeded: 'Muitas chamadas seguidas. Espere alguns segundos e tente de novo.',
  forbidden: 'O Google recusou a operação (sem permissão para este canal ou vídeo).',
  insufficientPermissions: 'Falta uma permissão do Google para isso. Clique em "Dar permissão" na conexão do canal.',
  uploadLimitExceeded: 'O canal atingiu o limite de uploads do YouTube por hoje.',
  invalid_grant: 'O acesso a este canal expirou ou foi revogado. Clique em "Reconectar".',
  keyInvalid: 'A API key não é válida. Confira em Conexões → Credenciais.',
  badRequest: 'O Google recusou o pedido (dados inválidos).',
  accessNotConfigured: 'A API não está ativada no seu projeto do Google Cloud (ative a YouTube Data API v3 e a YouTube Analytics API).',
  SERVICE_DISABLED: 'A API não está ativada no seu projeto do Google Cloud (ative a YouTube Data API v3 e a YouTube Analytics API).',
  API_KEY_SERVICE_BLOCKED: 'A API key está restrita e não pode usar esta API. No Google Cloud, libere a YouTube Data API v3 nessa chave.',
  unauthorized: 'O login expirou. Clique em "Reconectar".',
};

/** extrai o `reason` de uma resposta de erro do Google (Data API, Analytics ou OAuth) */
export function motivoDoErro(status, corpo) {
  if (corpo && typeof corpo.error === 'string') return corpo.error; // OAuth: { error: 'invalid_grant' }
  const e = corpo?.error || {};
  const detalhe = (e.details || []).find((d) => d.reason)?.reason;
  const motivo = e.errors?.[0]?.reason || detalhe || e.status;
  if (motivo) return motivo;
  return status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status >= 500 ? 'backendError' : 'badRequest';
}
export function mensagemDoErro(motivo, corpo) {
  return MENSAGENS[motivo] || `Erro do Google (${motivo})${corpo?.error?.message ? ': ' + String(corpo.error.message).replace(/<[^>]+>/g, '').slice(0, 200) : ''}.`;
}

/**
 * @param {object} o
 * @param {object} o.cota       criarCota(db)
 * @param {Function} [o.fetch]  trocável nos testes (mock HTTP)
 */
export function criarClienteGoogle({ cota, fetch: f = globalThis.fetch }) {
  /**
   * chamar('videos.list', { part: 'snippet' }, { token } | { apiKey })
   * opções: base (DATA_API|ANALYTICS_API), caminho (padrão = 1ª parte do método), metodoHttp, corpo, conexaoId
   */
  async function chamar(metodo, params = {}, { token, apiKey, base = DATA_API, caminho, metodoHttp = 'GET', corpo, conexaoId = null, semCota = false } = {}) {
    if (!semCota) cota.garantir(metodo);
    const url = new URL(base + '/' + (caminho || metodo.split('.')[0]));
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, Array.isArray(v) ? v.join(',') : String(v));
    if (apiKey) url.searchParams.set('key', apiKey);
    const cab = { Accept: 'application/json' };
    if (token) cab.Authorization = 'Bearer ' + token;
    if (corpo !== undefined) cab['Content-Type'] = 'application/json';
    let r;
    try { r = await f(url, { method: metodoHttp, headers: cab, body: corpo !== undefined ? JSON.stringify(corpo) : undefined }); }
    catch { throw new ErroGoogle('rede', 'Sem conexão com o Google. Confira a internet e tente de novo.'); }
    const texto = await r.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : {}; } catch { dados = {}; }
    if (!r.ok) {
      const motivo = motivoDoErro(r.status, dados);
      if (motivo === 'quotaExceeded' || motivo === 'dailyLimitExceeded') cota.marcarEsgotada();
      else if (!semCota) cota.registrar(metodo, conexaoId); // o Google cobra mesmo chamadas que falham
      throw new ErroGoogle(motivo, mensagemDoErro(motivo, dados), r.status);
    }
    if (!semCota) cota.registrar(metodo, conexaoId);
    return dados;
  }
  return { chamar };
}
