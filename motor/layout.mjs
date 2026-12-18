// =====================================================================================
// VolktraEditor — LAYOUT DE LIVE para os cortes 9:16 (gameplay com webcam).
// O vídeo original (16:9, com a webcam em algum canto) vira 1080x1920 com a cam e o jogo separados:
//   tipo  "cam-jogo"        webcam em cima, jogo embaixo (o clássico)
//         "jogo-cam"        jogo em cima, webcam embaixo
//         "jogo-cam-canto"  jogo na tela toda + webcam pequena num canto (canto: "esq" | "dir")
//         "jogo"            só o jogo (cortado para 9:16)
//         "cam"             só a webcam
//         "normal"          sem layout (corte comum, com focoX)
//   cam / jogo   { x, y, w, h } em frações do quadro original (0–1) — marcados pelo usuário na tela
//   proporcaoCam  altura da faixa da webcam (0.25–0.5 da tela; padrão 0.38)
//   legenda       "meio" (na emenda cam/jogo) | "baixo" | "cima"
//   focoX         centro do corte do jogo na horizontal (0–1)
// Devolve o filtro do ffmpeg + a altura sugerida da legenda e dos textos que pulam.
// =====================================================================================
const par = (n) => Math.max(2, Math.round(n / 2) * 2);
const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
export const TIPOS_LAYOUT = ['cam-jogo', 'jogo-cam', 'jogo-cam-canto', 'jogo', 'cam', 'normal'];

/** retângulo em px do original (sempre dentro do quadro e com tamanho par) */
function regiao(r, VW, VH) {
  const q = { x: 0, y: 0, w: 1, h: 1, ...(r || {}) };
  const x = limitar(+q.x || 0, 0, 0.98), y = limitar(+q.y || 0, 0, 0.98);
  const w = limitar(+q.w || 1, 0.02, 1 - x), h = limitar(+q.h || 1, 0.02, 1 - y);
  const px = Math.floor(x * VW / 2) * 2, py = Math.floor(y * VH / 2) * 2;
  return { x: px, y: py, w: Math.min(par(w * VW), Math.floor((VW - px) / 2) * 2), h: Math.min(par(h * VH), Math.floor((VH - py) / 2) * 2) };
}

/** confere e completa o layout vindo da tela/edicao.json */
export function normalizarLayout(l) {
  if (!l || !TIPOS_LAYOUT.includes(l.tipo) || l.tipo === 'normal') return null;
  if (['cam-jogo', 'jogo-cam', 'jogo-cam-canto', 'cam'].includes(l.tipo) && !(l.cam && l.cam.w > 0 && l.cam.h > 0)) throw new Error('O layout com webcam precisa da área da webcam marcada.');
  return {
    tipo: l.tipo, cam: l.cam || null, jogo: l.jogo || { x: 0, y: 0, w: 1, h: 1 },
    proporcaoCam: limitar(+l.proporcaoCam || 0.38, 0.25, 0.5), legenda: ['meio', 'baixo', 'cima'].includes(l.legenda) ? l.legenda : 'meio',
    canto: l.canto === 'esq' ? 'esq' : 'dir', focoX: limitar(l.focoX ?? 0.5, 0, 1),
  };
}

/**
 * filtro do ffmpeg que monta o quadro 9:16. Entrada [0:v]; saída [v].
 * Devolve { filtro, legendaY, carimboY, faixas } (faixas = onde fica cada parte, para a prévia/conferência)
 */
export function filtroLayout(layout, VW, VH, { W = 1080, H = 1920, FPS = 30 } = {}) {
  const L = normalizarLayout(layout);
  if (!L) return null;
  const cam = L.cam ? regiao(L.cam, VW, VH) : null;
  const jogo = regiao(L.jogo, VW, VH);
  const fx = L.focoX.toFixed(3);
  const crop = (r) => `crop=${r.w}:${r.h}:${r.x}:${r.y}`;
  const preencher = (w, h, foco = '0.5') => `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:(iw-${w})*${foco}:(ih-${h})/2,setsar=1`;
  const EMENDA = 'drawbox=x=0:y=%Y%:w=iw:h=6:color=0x22F23C@0.95:t=fill';
  let filtro, legendaY, carimboY, faixas;
  if (L.tipo === 'cam-jogo' || L.tipo === 'jogo-cam') {
    const Hc = par(H * L.proporcaoCam), Hg = H - Hc;
    const camF = `[c0]${crop(cam)},${preencher(W, Hc)}[cam]`;
    const jogoF = `[j0]${crop(jogo)},${preencher(W, Hg, fx)}[jogo]`;
    const camEmCima = L.tipo === 'cam-jogo';
    const emenda = camEmCima ? Hc : Hg;
    filtro = `[0:v]fps=${FPS},split=2[c0][j0];${camF};${jogoF};${camEmCima ? '[cam][jogo]' : '[jogo][cam]'}vstack=inputs=2,${EMENDA.replace('%Y%', emenda - 3)}[v]`;
    legendaY = L.legenda === 'meio' ? emenda : L.legenda === 'cima' ? 330 : 1440;
    carimboY = camEmCima ? Math.round(Hc + Hg * 0.32) : Math.max(330, Math.round(Hg * 0.42));
    faixas = camEmCima ? { cam: [0, Hc], jogo: [Hc, H] } : { jogo: [0, Hg], cam: [Hg, H] };
  } else if (L.tipo === 'jogo-cam-canto') {
    const Wc = par(W * 0.42), hc = par(Wc * cam.h / cam.w), borda = 6;
    const x = L.canto === 'esq' ? 40 : W - Wc - 40, y = 270;
    filtro = `[0:v]fps=${FPS},split=2[c0][j0];[j0]${crop(jogo)},${preencher(W, H, fx)}[fundo];`
      + `[c0]${crop(cam)},scale=${Wc - borda * 2}:${hc - borda * 2}:flags=lanczos,setsar=1,pad=${Wc}:${hc}:${borda}:${borda}:color=0x22F23C[cam];`
      + `[fundo][cam]overlay=${x}:${y}[v]`;
    legendaY = L.legenda === 'meio' ? 980 : L.legenda === 'cima' ? Math.min(1300, y + hc + 120) : 1440;
    carimboY = Math.min(1180, y + hc + 230);
    faixas = { jogo: [0, H], cam: [y, y + hc] };
  } else {
    const r = L.tipo === 'cam' ? cam : jogo;
    filtro = `[0:v]fps=${FPS},${crop(r)},${preencher(W, H, L.tipo === 'jogo' ? fx : '0.5')}[v]`;
    legendaY = L.legenda === 'meio' ? 960 : L.legenda === 'cima' ? 330 : 1440;
    carimboY = 720;
    faixas = { [L.tipo]: [0, H] };
  }
  return { filtro, legendaY, carimboY, faixas, layout: L };
}
