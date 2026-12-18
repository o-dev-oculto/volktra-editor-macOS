// =====================================================================================
// VolktraEditor — onde ficam as bibliotecas (serve para todos os scripts do motor)
// Tudo vem do node_modules da pasta principal (instalado pelo "Instalar VolktraEditor.command" no Mac).
// Nenhum script deve apontar para caminhos fixos de disco (E:\...): o VolktraEditor roda em qualquer pasta.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PASTA_CLAUDE as PASTA_CLAUDE_SO, atalho } from './plataforma.mjs'; // também põe Homebrew e ~/.local/bin no PATH

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// modelos do Whisper (baixados 1x pelo instalador ou no primeiro uso)
export const PASTA_MODELOS_VOZ = path.join(RAIZ, 'modelos-voz');
// todos os vídeos (video-*) e narrações (voz-*) ficam juntos em projetos\
export const PROJETOS = path.join(RAIZ, 'projetos');

// Claude Code: o instalador oficial põe o "claude" em ~/.local/bin, que às vezes não está no PATH (e no Mac, programa aberto
// pelo Finder não herda o PATH do Terminal). O plataforma.mjs soma essa pasta (e a do Homebrew) ao PATH deste processo
// e de tudo que ele chamar: "Editar agora", roteiro, instalador.
export const PASTA_CLAUDE = PASTA_CLAUDE_SO;

// --pasta video-NOME (ou projetos\video-NOME, ou caminho completo) → caminho da pasta.
// Procura primeiro em projetos\; se não achar, usa a partir da pasta principal (ex.: interface\amostras-trabalho).
export function resolverPasta(nome = '.') {
  if (path.isAbsolute(nome)) return nome;
  const emProjetos = path.resolve(PROJETOS, nome);
  const daRaiz = path.resolve(RAIZ, nome);
  if (fs.existsSync(emProjetos)) return emProjetos;
  if (fs.existsSync(daRaiz)) return daRaiz;
  // pasta nova (ainda não existe): video-*/voz-* nascem em projetos\
  return /^(video|voz)-/i.test(path.basename(nome)) && !nome.includes(path.sep) && !nome.includes('/') ? emProjetos : daRaiz;
}

const req = createRequire(path.join(RAIZ, 'package.json'));
const INSTALAR = `Rode o "${atalho('Instalar')}" (dois cliques) e tente de novo.`;
// nos scripts de terminal: mostra a mensagem sem a "sujeira" do erro e fecha
const sair = (e) => { console.error(`\n${e.message}\n`); process.exit(1); };

function carregar(nome) {
  try { return req(nome); } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND') throw new Error(`Falta a biblioteca "${nome}". ${INSTALAR}`);
    throw e;
  }
}

// caminho do ffmpeg.exe (ffmpeg-static) — dá erro claro se não estiver instalado
export function ffmpeg() {
  const p = carregar('ffmpeg-static');
  if (!p || !fs.existsSync(p)) throw new Error(`O ffmpeg não foi baixado. ${INSTALAR}`);
  return p;
}
export function exigirFfmpeg() { try { return ffmpeg(); } catch (e) { sair(e); } }
export function playwright() { try { return carregar('playwright'); } catch (e) { sair(e); } }

// @huggingface/transformers (Whisper local), já apontando para a pasta de modelos
export async function transformers() {
  let arq;
  try { arq = req.resolve('@huggingface/transformers'); } catch { sair(new Error(`Falta a biblioteca "@huggingface/transformers". ${INSTALAR}`)); }
  // o pacote expõe a versão Node em dist/transformers.node.mjs
  const mjs = path.join(arq.slice(0, arq.lastIndexOf(`${path.sep}dist${path.sep}`)), 'dist', 'transformers.node.mjs');
  const mod = await import(pathToFileURL(fs.existsSync(mjs) ? mjs : arq).href);
  const tr = mod.env ? mod : mod.default;
  tr.env.cacheDir = PASTA_MODELOS_VOZ;
  return tr;
}
