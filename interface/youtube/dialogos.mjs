// Módulo YouTube — janelas do sistema para escolher arquivos/pasta (a página não entrega o caminho do arquivo; o servidor
// local abre a janela "Abrir" do sistema — Finder no Mac — e recebe os caminhos de verdade, sem copiar nada).
import fs from 'node:fs';
import path from 'node:path';
import { janelaArquivos, janelaPasta, mostrarArquivo } from '../../motor/plataforma.mjs';

export const EXT_VIDEO = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv', '.flv', '.3gp', '.mpg', '.mpeg'];
export const EXT_THUMB = ['.jpg', '.jpeg', '.png', '.webp', '.bmp'];

let aberta = false;
async function umaPorVez(fn) {
  if (aberta) throw new Error('Já tem uma janela de escolher arquivo aberta (ela pode estar atrás da janela do VolktraEditor).');
  aberta = true;
  try { return await fn(); } finally { aberta = false; }
}

/** janela "Abrir" com vários arquivos. tipo = 'video' | 'thumb' */
export async function escolherArquivos({ tipo = 'video', varios = true } = {}) {
  const exts = tipo === 'thumb' ? EXT_THUMB : EXT_VIDEO;
  const linhas = await umaPorVez(() => janelaArquivos({ titulo: tipo === 'thumb' ? 'Escolha a thumbnail' : 'Escolha os vídeos para enviar ao YouTube',
    exts, varios, nomeFiltro: tipo === 'thumb' ? 'Imagens' : 'Vídeos' }));
  return linhas.filter((f) => exts.includes(path.extname(f).toLowerCase()) && fs.existsSync(f));
}
/** janela "Escolher pasta" → vídeos de dentro dela (sem subpastas) */
export async function escolherPasta() {
  const pasta = await umaPorVez(() => janelaPasta({ titulo: 'Escolha a pasta com os vídeos' }));
  if (!pasta) return [];
  return fs.readdirSync(pasta).filter((f) => EXT_VIDEO.includes(path.extname(f).toLowerCase())).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map((f) => path.join(pasta, f));
}
/** mostra o arquivo selecionado no Finder/Explorer (nome antigo mantido: as rotas chamam assim) */
export function mostrarNoExplorer(arquivo) { mostrarArquivo(arquivo); }
