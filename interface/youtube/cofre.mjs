// Módulo YouTube — cofre de segredos (credenciais do Google Cloud e tokens OAuth).
// Mac: uma chave guardada no Chaveiro (Keychain) da conta do usuário + AES-256-GCM (motor/plataforma.mjs).
// Windows: DPAPI. Nos dois, o arquivo cofre.dat só abre na MESMA conta de usuário; copiado para outro computador, não abre.
// Nada fica em texto puro e a chave nunca passa pela linha de comando.
import fs from 'node:fs';
import path from 'node:path';
import { pastaDados } from './armazem.mjs';
import { cofreCifrar, cofreDecifrar, NOME_COFRE } from '../../motor/plataforma.mjs';

const ENTROPIA_PADRAO = 'VolktraEditor-YouTube-v1';

/** Cofre em memória + arquivo cifrado. `cifrar`/`decifrar` trocáveis nos testes.
 *  area/entropia: o mesmo cofre serve a área Instagram (outro arquivo e outra entropia). */
export function criarCofre({ arquivo = path.join(pastaDados(), 'cofre.dat'), area = 'YouTube', entropia = ENTROPIA_PADRAO, cifrar = (b) => cofreCifrar(b, entropia), decifrar = (b) => cofreDecifrar(b, entropia) } = {}) {
  let dados = null;      // { chave: valor } decifrado, só em memória
  let fila = Promise.resolve();

  async function carregar() {
    if (dados) return dados;
    if (!fs.existsSync(arquivo)) return (dados = {});
    try { dados = JSON.parse((await decifrar(fs.readFileSync(arquivo))).toString('utf8')); }
    catch { throw new Error(`Não consegui abrir o cofre da área ${area} (foi criado em outra conta ou outro computador? — ${NOME_COFRE}). Apague as credenciais em Conexões e cadastre de novo.`); }
    return dados;
  }
  async function salvar() {
    const cifrado = await cifrar(Buffer.from(JSON.stringify(dados), 'utf8'));
    const temp = arquivo + '.parcial';
    fs.writeFileSync(temp, cifrado);
    fs.renameSync(temp, arquivo);
  }
  // gravações em fila (duas ao mesmo tempo não se atropelam)
  const emFila = (fn) => (fila = fila.then(fn, fn));

  return {
    async ler(chave) { return (await carregar())[chave] ?? null; },
    gravar(chave, valor) { return emFila(async () => { await carregar(); dados[chave] = valor; await salvar(); }); },
    apagar(chave) { return emFila(async () => { await carregar(); delete dados[chave]; await salvar(); }); },
    /** apaga o cofre inteiro (quando o arquivo é de outra conta e não abre) */
    zerar() { return emFila(async () => { dados = {}; fs.rmSync(arquivo, { force: true }); }); },
  };
}
