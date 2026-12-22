// VolktraEditor — abrir como PROGRAMA (janela própria), e não como aba do navegador.
// Usa o "modo aplicativo" do Chrome (ou Edge/Chromium): janela sem abas e sem barra de endereço, com perfil próprio em
// <pasta do programa>/janela (Mac: ~/Library/Application Support/VolktraEditor; não mistura com o navegador do usuário).
// Também: vigia se a janela foi fechada (a página manda um "estou aqui" a cada 4 s) para o programa fechar junto,
// e cria o ícone + o atalho na Mesa (Mac: VolktraEditor.app; Linux: .desktop; Windows: .lnk).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { PASTA_APP, acharNavegador, abrirEndereco, MAC, LINUX, WINDOWS, atalho } from '../motor/plataforma.mjs';

export { PASTA_APP, acharNavegador };

/** abre a interface numa janela de programa. Sem Edge/Chrome: abre no navegador padrão (como antes) */
export function abrirJanela(url, { log = () => {} } = {}) {
  const exe = acharNavegador();
  if (!exe) { abrirNoNavegadorPadrao(url); log('Chrome/Edge não encontrado: abri no navegador padrão.'); return false; }
  const perfil = path.join(PASTA_APP, 'janela');
  const primeira = !fs.existsSync(perfil);
  fs.mkdirSync(perfil, { recursive: true });
  // não deixar o Edge desse perfil rodando escondido depois de fechar a janela (senão "fechar" não fecha o programa)
  const estado = path.join(perfil, 'Local State');
  try {
    const j = fs.existsSync(estado) ? JSON.parse(fs.readFileSync(estado, 'utf8')) : {};
    if (j.background_mode?.enabled !== false) { j.background_mode = { enabled: false }; fs.writeFileSync(estado, JSON.stringify(j)); }
  } catch {}
  const args = [`--app=${url}`, `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate,msEdgeStartupBoost',
    // janela minimizada/atrás de outra: sem isso o Edge segura o sinal da página (1 por minuto) e o programa fechava sozinho
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
  if (primeira) args.push('--window-size=1500,930');
  const p = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
  p.on('error', () => abrirNoNavegadorPadrao(url));
  p.unref();
  return true;
}
export function abrirNoNavegadorPadrao(url) { abrirEndereco(url); }

/**
 * Vigia da janela: o programa fecha quando nenhuma janela manda sinal por `tolerancia` ms e não há trabalho rodando
 * (edição do Claude, upload, voz...). ocupado() → texto do que está rodando, ou null.
 */
export function criarVigia({ ocupado = () => null, aoFechar, log = () => {}, tolerancia = 90_000, espera = 90_000 }) {
  const inicio = Date.now();
  let ultimo = 0, avisado = null;
  const timer = setInterval(() => {
    const semSinal = ultimo ? Date.now() - ultimo : Date.now() - inicio;
    if (semSinal < (ultimo ? tolerancia : espera)) { avisado = null; return; }
    const trabalho = ocupado();
    if (trabalho) { if (avisado !== trabalho) { log(`Janela fechada, mas ainda ${trabalho}: termino em segundo plano antes de fechar.`); avisado = trabalho; } return; }
    clearInterval(timer);
    log('Janela fechada: encerrando o VolktraEditor.');
    aoFechar();
  }, 3000);
  timer.unref?.();
  return {
    sinal() { ultimo = Date.now(); },
    // a página está saindo (fechou ou recarregou): se não voltar a mandar sinal em ~5 s, fecha
    saiu() { ultimo = Date.now() - tolerancia + 8000; },
  };
}

/** ícone (V verde em fundo preto) em interface\icone.ico/.png — gerado com o ffmpeg e a fonte da biblioteca */
export function garantirIcone({ RAIZ, ffmpeg }) {
  const ico = path.join(RAIZ, 'interface', 'icone.ico'), png = path.join(RAIZ, 'interface', 'icone.png');
  if (fs.existsSync(ico) && fs.existsSync(png)) return { ico, png };
  const fonte = ['exo-2-900.ttf', 'russo-one-400.ttf', 'ariblk.ttf'].map((f) => path.join(RAIZ, 'fontes', f)).find((f) => fs.existsSync(f));
  if (!fonte) return null;
  const f = fonte.replace(/\\/g, '/').replace(/:/g, '\\:');
  const filtro = `color=c=0x050605:s=256x256,format=rgba,drawbox=x=10:y=10:w=236:h=236:color=0x22F23C@0.16:t=fill,`
    + `drawbox=x=10:y=10:w=236:h=236:color=0x22F23C@0.85:t=6,`
    + `drawtext=fontfile='${f}':text='V':fontsize=190:fontcolor=0x22F23C:x=(w-tw)/2:y=(h-th)/2+6:shadowcolor=0x22F23C@0.5:shadowx=0:shadowy=0`;
  const r1 = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', filtro, '-frames:v', '1', png], { windowsHide: true });
  if (r1.status !== 0) return null;
  const r2 = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', png, '-vf', 'scale=256:256', ico], { windowsHide: true });
  return r2.status === 0 ? { ico, png } : null;
}

/** atalho "VolktraEditor" na Mesa/Área de Trabalho. Devolve o caminho criado ou null. */
export function criarAtalho({ RAIZ, ico, png }) {
  if (process.env.VOLKTRA_SEM_ATALHO === '1') return null; // testes numa cópia do programa
  if (MAC) return criarAppMac({ RAIZ, png });
  if (LINUX) return criarDesktopLinux({ RAIZ, png });
  if (!WINDOWS) return null;
  const bat = path.join(RAIZ, 'Abrir VolktraEditor.command');
  const ps = `$d=[Environment]::GetFolderPath('Desktop'); $l=Join-Path $d 'VolktraEditor.lnk';
$s=(New-Object -ComObject WScript.Shell).CreateShortcut($l); $s.TargetPath=$env:VE_BAT; $s.WorkingDirectory=$env:VE_RAIZ;
$s.WindowStyle=7; $s.Description='VolktraEditor'; if ($env:VE_ICO) { $s.IconLocation=$env:VE_ICO + ',0' }; $s.Save(); Write-Output $l`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, VE_BAT: bat, VE_RAIZ: RAIZ, VE_ICO: ico || '' } });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * Mac: VolktraEditor.app na Mesa (e em ~/Applications, para achar no Launchpad/Spotlight). É um "app" mínimo: um script que
 * entra na pasta do VolktraEditor e abre o programa (sem janela do Terminal). Criado aqui, no próprio Mac: não ganha a
 * "quarentena" do macOS, então abre com dois cliques. Mudou a pasta do VolktraEditor de lugar → rodar o instalador de novo.
 */
function criarAppMac({ RAIZ, png }) {
  const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
  const script = ['#!/bin/bash',
    '# VolktraEditor: abre o programa (criado pelo instalador; aponta para a pasta abaixo)',
    'export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"',
    `cd ${q(RAIZ)} || exit 1`,
    `exec /bin/bash ./${q(atalho('Abrir'))} --sem-terminal`, ''].join('\n');
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>VolktraEditor</string>
  <key>CFBundleDisplayName</key><string>VolktraEditor</string>
  <key>CFBundleIdentifier</key><string>com.volktra.editor</string>
  <key>CFBundleExecutable</key><string>VolktraEditor</string>
  <key>CFBundleIconFile</key><string>icone</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>
`;
  // ícone .icns a partir do icone.png (sips e iconutil vêm no macOS)
  let icns = null;
  if (png && fs.existsSync(png)) {
    const conj = path.join(os.tmpdir(), `volktra-${process.pid}.iconset`);
    fs.rmSync(conj, { recursive: true, force: true }); fs.mkdirSync(conj);
    for (const t of [16, 32, 128, 256, 512]) {
      spawnSync('sips', ['-z', String(t), String(t), png, '--out', path.join(conj, `icon_${t}x${t}.png`)]);
      spawnSync('sips', ['-z', String(t * 2), String(t * 2), png, '--out', path.join(conj, `icon_${t}x${t}@2x.png`)]);
    }
    const saida = path.join(os.tmpdir(), `volktra-${process.pid}.icns`);
    if (spawnSync('iconutil', ['-c', 'icns', conj, '-o', saida]).status === 0) icns = saida;
    fs.rmSync(conj, { recursive: true, force: true });
  }
  let primeiro = null;
  for (const pasta of [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Applications')]) {
    try {
      const app = path.join(pasta, 'VolktraEditor.app');
      fs.rmSync(app, { recursive: true, force: true });
      fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
      fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
      fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist);
      const exe = path.join(app, 'Contents', 'MacOS', 'VolktraEditor');
      fs.writeFileSync(exe, script); fs.chmodSync(exe, 0o755);
      if (icns) fs.copyFileSync(icns, path.join(app, 'Contents', 'Resources', 'icone.icns'));
      spawnSync('touch', [app]); // o Finder relê o ícone
      primeiro ||= app;
    } catch { }
  }
  if (icns) fs.rmSync(icns, { force: true });
  return primeiro;
}

/** Linux: VolktraEditor.desktop no menu de aplicativos e na Área de Trabalho */
function criarDesktopLinux({ RAIZ, png }) {
  const conteudo = ['[Desktop Entry]', 'Type=Application', 'Name=VolktraEditor', 'Comment=Editor de vídeos para redes sociais',
    `Exec=/bin/bash "${path.join(RAIZ, atalho('Abrir'))}" --sem-terminal`, `Path=${RAIZ}`, ...(png ? [`Icon=${png}`] : []),
    'Terminal=false', 'Categories=AudioVideo;Video;', ''].join('\n');
  let primeiro = null;
  for (const pasta of [path.join(os.homedir(), '.local', 'share', 'applications'), path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Área de Trabalho')]) {
    try {
      if (!fs.existsSync(path.dirname(pasta))) continue;
      fs.mkdirSync(pasta, { recursive: true });
      const arq = path.join(pasta, 'VolktraEditor.desktop');
      fs.writeFileSync(arq, conteudo); fs.chmodSync(arq, 0o755);
      spawnSync('gio', ['set', arq, 'metadata::trusted', 'true']); // GNOME: deixa abrir com dois cliques
      primeiro ||= arq;
    } catch { }
  }
  return primeiro;
}
