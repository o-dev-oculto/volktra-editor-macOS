// Limpar arquivos temporários (Meus vídeos → "🧹 Limpar arquivos temporários").
// Apaga só o que o motor refaz sozinho: o que fica dentro de trabalho\ de cada projeto (projetos\*) e dos exemplos
// (exemplos\*) — quadros e pedaços de gravação, prévias, folhas de conferência, áudios e vídeos intermediários — e envios
// que pararam no meio (*.parcial com mais de 6 h). Nunca apaga o vídeo pronto, o original, a narração, os cortes nem os .json.
//
// Fica SEMPRE (mesmo dentro de trabalho\):
//   - arquivo citado no edicao.json/pedido.json do projeto (ex.: "trabalho/fundo.mp4", "trabalho/base.mov");
//   - fundo* (pessoa na câmera, feito pelo programa) e enxuto* (vídeo sem pausas que o editor e o Editor da tela usam);
//   - .json/.jsonl/.txt/.srt/.md/.mjs/.cmd (andamento, histórico do Claude, chat da live: pequenos e às vezes sem volta);
//   - pastas que não estão na lista do que se refaz (aovivo-fala, chat-ao-vivo, testes do usuário…);
//   - audio16k.f32 enquanto houver transcrição pela metade (transcricao-parcial.json) para retomar.
// Pula o projeto inteiro se ele estiver ocupado (editando, gravando live, baixando, gerando cortes…) ou se algo dentro
// do trabalho\ mudou nos últimos 20 min (gravação rodando por fora do programa, pelo Claude Code ou por um .command).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const PASTAS_REFAZ = new Set(['render-animado', 'render', 'quadros', 'previa', 'cortes', 'folha-quadros']);
const EXT_REFAZ = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.ts', '.wav', '.mp3', '.m4a', '.aac', '.ogg', '.flac',
  '.jpg', '.jpeg', '.png', '.webp', '.ass', '.log', '.f32', '.raw', '.parcial', '.html']);
const RECENTE_MS = 20 * 60_000;
const PARCIAL_VELHO_MS = 6 * 3600_000;

// tamanho e última mudança de um arquivo ou pasta (recursivo)
async function medir(alvo) {
  let bytes = 0, mudou = 0;
  let st; try { st = await fsp.lstat(alvo); } catch { return { bytes, mudou }; }
  if (!st.isDirectory()) return { bytes: st.size, mudou: st.mtimeMs };
  mudou = st.mtimeMs;
  let itens = []; try { itens = await fsp.readdir(alvo, { withFileTypes: true }); } catch {}
  for (const d of itens) {
    const r = await medir(path.join(alvo, d.name));
    bytes += r.bytes; mudou = Math.max(mudou, r.mudou);
  }
  return { bytes, mudou };
}

// nomes de dentro de trabalho\ que o edicao.json/pedido.json do projeto usam como entrada
function citadosNoProjeto(pasta) {
  const nomes = new Set();
  for (const arq of ['edicao.json', 'pedido.json']) {
    let txt = ''; try { txt = fs.readFileSync(path.join(pasta, arq), 'utf8'); } catch { continue; }
    for (const m of txt.matchAll(/trabalho(?:\/|\\\\)+([^"\\/]+)/gi)) nomes.add(m[1].toLowerCase());
  }
  return nomes;
}

function seRefaz(nome, ehPasta, citados, temParcialTranscricao) {
  const n = nome.toLowerCase();
  if (citados.has(n) || n.startsWith('fundo') || n.startsWith('enxuto')) return false;
  if (ehPasta) return PASTAS_REFAZ.has(n);
  const ext = path.extname(n);
  if (ext === '.f32' && temParcialTranscricao) return false;
  return EXT_REFAZ.has(ext);
}

/**
 * Lista o que dá para apagar.
 * @param {{ raizes: string[], ocupado: (pasta: string) => string|null, agora?: number }} o
 *   raizes = pastas que contêm projetos (projetos\, exemplos\); ocupado(pasta) = motivo para não mexer agora, ou null
 */
export async function planejarLimpeza({ raizes, ocupado, agora = Date.now() }) {
  const projetos = [], pulados = [];
  for (const raiz of raizes) {
    let dirs = []; try { dirs = await fsp.readdir(raiz, { withFileTypes: true }); } catch { continue; }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const pasta = path.join(raiz, d.name), trab = path.join(pasta, 'trabalho');
      const itens = [];
      // envios que pararam no meio, soltos na pasta do projeto (e em materiais\)
      for (const sub of ['', 'materiais']) {
        let arqs = []; try { arqs = await fsp.readdir(path.join(pasta, sub), { withFileTypes: true }); } catch {}
        for (const a of arqs) {
          if (!a.isFile() || !a.name.endsWith('.parcial')) continue;
          const st = await fsp.stat(path.join(pasta, sub, a.name)).catch(() => null);
          if (st && agora - st.mtimeMs > PARCIAL_VELHO_MS) itens.push({ caminho: path.join(pasta, sub, a.name), bytes: st.size });
        }
      }
      let dentro = []; try { dentro = await fsp.readdir(trab, { withFileTypes: true }); } catch {}
      if (dentro.length) {
        const citados = citadosNoProjeto(pasta);
        const parcial = fs.existsSync(path.join(trab, 'transcricao-parcial.json'));
        const total = await medir(trab);
        const motivo = ocupado(pasta) || (agora - total.mudou < RECENTE_MS ? 'mudou há menos de 20 minutos (pode estar gravando)' : null);
        if (motivo) { pulados.push({ nome: d.name, motivo }); continue; }
        for (const e of dentro) {
          if (!seRefaz(e.name, e.isDirectory(), citados, parcial)) continue;
          const caminho = path.join(trab, e.name);
          const { bytes } = await medir(caminho);
          itens.push({ caminho, bytes });
        }
      }
      const bytes = itens.reduce((s, i) => s + i.bytes, 0);
      if (itens.length) projetos.push({ nome: d.name, origem: path.basename(raiz), bytes, itens });
    }
  }
  projetos.sort((a, b) => b.bytes - a.bytes);
  return { bytes: projetos.reduce((s, p) => s + p.bytes, 0), projetos, pulados };
}

/** Apaga de vez (não vai para a Lixeira: são arquivos que o motor refaz). Devolve o que liberou e o que não deu. */
export async function limpar(o) {
  const plano = await planejarLimpeza(o);
  let liberados = 0, apagados = 0;
  const falhas = [];
  for (const p of plano.projetos) {
    for (const i of p.itens) {
      try { await fsp.rm(i.caminho, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); liberados += i.bytes; apagados++; }
      catch { falhas.push(`${p.nome}\\trabalho\\${path.basename(i.caminho)}`); }
    }
  }
  return { liberados, apagados, falhas, pulados: plano.pulados };
}
