// Módulo YouTube — OAuth 2.0 do Google para app de computador:
// redirecionamento loopback (http://127.0.0.1:<porta>/oauth/callback) + PKCE (S256) + state anti-CSRF.
// Abre o navegador padrão do sistema (nunca WebView).
import crypto from 'node:crypto';

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

const G = 'https://www.googleapis.com/auth/';
// escopos por funcionalidade (pedidos aos poucos, só quando a função é usada)
export const ESCOPOS = {
  leitura: G + 'youtube.readonly',              // canal, vídeos, playlists
  upload: G + 'youtube.upload',                 // enviar vídeos
  edicao: G + 'youtube.force-ssl',              // editar SEO, thumbs, comentários
  analytics: G + 'yt-analytics.readonly',       // métricas do painel
  receita: G + 'yt-analytics-monetary.readonly', // receita estimada (opcional)
};
export const ESCOPO_PARA = Object.fromEntries(Object.entries(ESCOPOS).map(([k, v]) => [v, k]));

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const desafioDe = (verificador) => b64url(crypto.createHash('sha256').update(verificador).digest());
export function gerarPkce() {
  const verificador = b64url(crypto.randomBytes(48));                       // 64 caracteres
  return { verificador, desafio: desafioDe(verificador) };
}

/** fluxos de login em andamento (só em memória; valem 10 min) */
export function criarFluxos({ agora = () => Date.now() } = {}) {
  const pendentes = new Map();
  const limpar = () => { for (const [k, v] of pendentes) if (agora() - v.criado > 10 * 60_000) pendentes.delete(k); };
  return {
    novo(dados) {
      limpar();
      const state = b64url(crypto.randomBytes(24));
      const pkce = gerarPkce();
      pendentes.set(state, { ...dados, pkce, criado: agora() });
      return { state, pkce };
    },
    /** pega e remove (state só vale uma vez) */
    tirar(state) {
      limpar();
      if (typeof state !== 'string' || !pendentes.has(state)) return null;
      const v = pendentes.get(state); pendentes.delete(state); return v;
    },
  };
}

export function urlDeLogin({ clientId, redirectUri, escopos, state, desafio, dica }) {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
    scope: escopos.join(' '), state, code_challenge: desafio, code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true',
    ...(dica ? { login_hint: dica } : {}),
  }).toString();
  return u.toString();
}

async function postarForm(f, url, campos) {
  let r;
  try { r = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(campos).toString() }); }
  catch { const e = new Error('Sem conexão com o Google. Confira a internet.'); e.codigo = 'rede'; throw e; }
  let dados = {};
  try { dados = await r.json(); } catch {}
  if (!r.ok) {
    const motivo = typeof dados.error === 'string' ? dados.error : 'oauth';
    const msg = motivo === 'invalid_grant' ? 'O acesso a este canal expirou ou foi revogado. Clique em "Reconectar".'
      : motivo === 'invalid_client' ? 'Client ID ou Client Secret errado. Confira em Credenciais.'
      : `O Google recusou o login (${motivo}).`;
    const e = new Error(msg); e.codigo = motivo; e.status = r.status; throw e;
  }
  return dados;
}

export function criarOAuth({ fetch: f = globalThis.fetch } = {}) {
  return {
    trocarCodigo: ({ clientId, clientSecret, code, verificador, redirectUri }) =>
      postarForm(f, TOKEN_URL, { client_id: clientId, client_secret: clientSecret, code, code_verifier: verificador, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    renovar: ({ clientId, clientSecret, refreshToken }) =>
      postarForm(f, TOKEN_URL, { client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    async revogar(token) { try { await postarForm(f, REVOKE_URL, { token }); return true; } catch { return false; } },
  };
}
