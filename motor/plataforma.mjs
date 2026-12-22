// =====================================================================================
// VolktraEditor — O QUE MUDA DE UM SISTEMA PARA OUTRO (macOS, Linux e Windows)
// Todo o resto do programa chama estas funções em vez de falar direto com o sistema (Finder/Explorer, janelas de
// escolher arquivo, Lixeira, cofre de senhas, placa de vídeo, navegador, fontes, atalhos...).
// Versão do macOS: é a principal desta pasta. Linux: já tem o caminho pronto aqui (testar quando a versão Linux começar).
// =====================================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';

export const SO = process.platform;               // 'darwin' | 'linux' | 'win32'
export const MAC = SO === 'darwin';
export const LINUX = SO === 'linux';
export const WINDOWS = SO === 'win32';
export const NOME_SO = MAC ? 'macOS' : LINUX ? 'Linux' : 'Windows';
/** no Windows o PowerShell bloqueia "npm"; no Mac/Linux é "npm" mesmo */
export const NPM = WINDOWS ? 'npm.cmd' : 'npm';
export const NPX = WINDOWS ? 'npx.cmd' : 'npx';

/** atalhos de dois cliques da pasta principal: .command no Mac (abre no Terminal), .sh no Linux, .bat no Windows */
export const EXT_ATALHO = MAC ? '.command' : LINUX ? '.sh' : '.bat';
export const atalho = (acao) => `${acao} VolktraEditor${EXT_ATALHO}`; // 'Abrir' | 'Instalar' | 'Atualizar'
/** nome do gerenciador de arquivos, para os textos da tela */
export const GERENCIADOR = MAC ? 'Finder' : LINUX ? 'gerenciador de arquivos' : 'Explorer';

/** dados do programa fora da pasta dele (janela, YouTube, mídia, atualização, yt-dlp) */
/** (VOLKTRA_DADOS = outra pasta, só para os testes automáticos) */
export const PASTA_APP = process.env.VOLKTRA_DADOS ? path.join(process.env.VOLKTRA_DADOS, 'VolktraEditor') : MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'VolktraEditor')
  : LINUX ? path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'VolktraEditor')
  : path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'VolktraEditor');

/** onde o instalador oficial do Claude Code põe o "claude" (os 3 sistemas usam ~/.local/bin) */
export const PASTA_CLAUDE = path.join(os.homedir(), '.local', 'bin');
export const EXE_CLAUDE = path.join(PASTA_CLAUDE, WINDOWS ? 'claude.exe' : 'claude');

/** põe uma pasta no PATH deste processo (e de tudo que ele chamar), se ainda não estiver */
export function somarAoPath(pasta) {
  if (!pasta || !fs.existsSync(pasta)) return;
  const sep = WINDOWS ? ';' : ':';
  const norm = (p) => { const r = path.resolve(p.trim() || '.'); return WINDOWS ? r.toLowerCase() : r; };
  const partes = (process.env.PATH || '').split(sep).map(norm);
  if (!partes.includes(norm(pasta))) process.env.PATH = `${process.env.PATH || ''}${sep}${pasta}`;
}
// Mac: programa aberto por dois cliques (Finder) não herda o PATH do Terminal → Homebrew e ~/.local/bin podem faltar
if (MAC) for (const p of ['/opt/homebrew/bin', '/usr/local/bin', PASTA_CLAUDE]) somarAoPath(p);
else somarAoPath(PASTA_CLAUDE);

// ------------------------------------------------------------------ vídeo: codificador da placa
const NOMES_PLACA = { h264_videotoolbox: 'Apple (VideoToolbox)', h264_nvenc: 'NVIDIA (NVENC)', h264_qsv: 'Intel (Quick Sync)', h264_amf: 'AMD (AMF)' };
export const nomePlaca = (cod) => NOMES_PLACA[cod] || cod;
/**
 * Lista de codificadores na ordem de tentativa, a partir da lista do Windows de cada script
 * ([['h264_nvenc', ...], ['h264_qsv', ...], ['h264_amf', ...], ['libx264', ...]]).
 * Mac: VideoToolbox (chip Apple ou placa do Mac) e depois o x264 — NVENC/Quick Sync/AMF não existem no ffmpeg do Mac.
 * Linux: NVENC (placa NVIDIA) e depois o x264.  Windows: a lista como veio.
 * `bitrate` = qualidade do VideoToolbox (ele não tem o modo "qualidade constante" em todo Mac).
 */
export function codecsVideo(listaWindows, { bitrate = '16M' } = {}) {
  if (WINDOWS) return listaWindows;
  const x264 = listaWindows.filter(([c]) => c === 'libx264');
  if (MAC) return [['h264_videotoolbox', '-b:v', bitrate, '-maxrate', bitrate, '-bufsize', bitrate, '-profile:v', 'high', '-allow_sw', '1'], ...x264];
  return [...listaWindows.filter(([c]) => c === 'h264_nvenc'), ...x264];
}

// ------------------------------------------------------------------ navegador (gravar quadros, carrossel, janela do programa)
/** canais do Playwright na ordem de tentativa (undefined = o Chromium que o Playwright baixa) */
export const CANAIS_NAVEGADOR = MAC ? ['chrome', 'msedge', undefined] : LINUX ? ['chrome', undefined, 'msedge'] : ['msedge', 'chrome', undefined];
/** argumentos de placa de vídeo para o navegador que desenha os quadros (Direct3D só existe no Windows; no Mac é Metal) */
export const ARGS_GPU_NAVEGADOR = [WINDOWS ? '--use-angle=d3d11' : MAC ? '--use-angle=metal' : '--use-angle=gl',
  '--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-gpu-vsync', '--disable-frame-rate-limit'];

/** Chrome/Edge/Chromium instalado (para a janela de programa, modo --app) */
export function acharNavegador() {
  const c = [];
  if (MAC) {
    for (const base of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      c.push(path.join(base, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'));
      c.push(path.join(base, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'));
      c.push(path.join(base, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
      c.push(path.join(base, 'Brave Browser.app', 'Contents', 'MacOS', 'Brave Browser'));
    }
  } else if (LINUX) {
    for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
      const r = spawnSync('which', [n], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim()) c.push(r.stdout.trim());
    }
  } else {
    const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const b of bases) c.push(path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    for (const b of bases) c.push(path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  return c.find((x) => fs.existsSync(x)) || null;
}

/** abre um endereço no navegador padrão */
export function abrirEndereco(url) {
  if (WINDOWS) execFile('rundll32', ['url.dll,FileProtocolHandler', url], { windowsHide: true });
  else execFile(MAC ? 'open' : 'xdg-open', [url], () => {});
}

// ------------------------------------------------------------------ Finder / Explorer
/** abre uma pasta (ou arquivo, no programa padrão) */
export function abrirPasta(alvo) {
  if (WINDOWS) execFile('explorer.exe', [alvo], { windowsHide: false }, () => {});
  else execFile(MAC ? 'open' : 'xdg-open', [alvo], () => {});
}
/** mostra o arquivo selecionado na pasta dele */
export function mostrarArquivo(arquivo) {
  if (WINDOWS) execFile('explorer.exe', ['/select,', arquivo], { windowsHide: false }, () => {});
  else if (MAC) execFile('open', ['-R', arquivo], () => {});
  else execFile('xdg-open', [path.dirname(arquivo)], () => {});
}

/** manda arquivos/pastas para a Lixeira. Devolve true se o sistema aceitou (quem chamou apaga o que sobrar). */
export function paraLixeira(caminhos) {
  if (!caminhos.length) return Promise.resolve(true);
  return new Promise((ok) => {
    let p;
    if (MAC) {
      // Finder: "delete" = mover para a Lixeira (dá para pôr de volta). Os caminhos vão pelo ambiente, não pelo texto do script.
      const js = 'ObjC.import("stdlib"); const F = Application("Finder"); const l = JSON.parse($.getenv("VOLKTRA_EXCLUIR"));'
        + ' for (const c of l) { try { F.delete(Path(c)); } catch (e) {} }';
      p = spawn('osascript', ['-l', 'JavaScript', '-e', js], { env: { ...process.env, VOLKTRA_EXCLUIR: JSON.stringify(caminhos) } });
    } else if (LINUX) {
      p = spawn('gio', ['trash', '--', ...caminhos]);
    } else {
      p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        'Add-Type -AssemblyName Microsoft.VisualBasic; $F = [Microsoft.VisualBasic.FileIO.FileSystem]; ' +
        'foreach ($c in ($env:VOLKTRA_EXCLUIR | ConvertFrom-Json)) { ' +
        "if (Test-Path -LiteralPath $c -PathType Container) { $F::DeleteDirectory($c, 'OnlyErrorDialogs', 'SendToRecycleBin') } " +
        "elseif (Test-Path -LiteralPath $c) { $F::DeleteFile($c, 'OnlyErrorDialogs', 'SendToRecycleBin') } }"],
      { windowsHide: true, env: { ...process.env, VOLKTRA_EXCLUIR: JSON.stringify(caminhos) } });
    }
    const t = setTimeout(() => p.kill(), 300_000);
    p.on('error', () => { clearTimeout(t); ok(false); });
    p.on('close', (c) => { clearTimeout(t); ok(c === 0); });
  });
}

/** notificação do sistema (tarefa demorada terminou). Os textos nunca entram no meio do script: vão como argumento/ambiente */
export function notificar(titulo, texto, icone) {
  let p;
  if (MAC) p = spawn('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', '--', titulo, texto], { stdio: 'ignore' });
  else if (LINUX) p = spawn('notify-send', ['--app-name=VolktraEditor', ...(icone ? ['--icon=' + icone] : []), '--', titulo, texto], { stdio: 'ignore' }); // sem o notify-send, só não avisa
  else return false;
  p.on('error', () => {}); p.unref();
  return true;
}

/** encerra um processo e os filhos dele (o Claude Code abre outros programas) */
export function matarArvore(proc) {
  if (!proc?.pid) return;
  try {
    if (WINDOWS) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
    else { try { process.kill(-proc.pid, 'SIGTERM'); } catch { proc.kill('SIGTERM'); } } // grupo inteiro (se abriu "detached")
  } catch { try { proc.kill('SIGKILL'); } catch { } }
}

// ------------------------------------------------------------------ janelas de escolher arquivo/pasta
// Mac: AppleScript (choose file / choose folder) · Linux: zenity ou kdialog · Windows: PowerShell + Windows Forms
const asTexto = (t) => '"' + String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

function rodarAppleScript(linhas) {
  return new Promise((ok, falha) => {
    execFile('osascript', linhas.flatMap((l) => ['-e', l]), { maxBuffer: 4 * 1024 * 1024, timeout: 30 * 60_000 }, (erro, stdout, stderr) => {
      if (erro) return /-128|cancel/i.test(String(stderr) + erro.message) ? ok([]) : falha(new Error('Não consegui abrir a janela do macOS.'));
      ok(String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    });
  });
}
function rodarLinux(args) {
  return new Promise((ok, falha) => {
    execFile('zenity', args, { maxBuffer: 4 * 1024 * 1024, timeout: 30 * 60_000 }, (erro, stdout) => {
      if (erro?.code === 'ENOENT') return falha(new Error('Instale o "zenity" para abrir a janela de escolher arquivos (ou arraste os arquivos para a tela).'));
      if (erro) return ok([]); // cancelou
      ok(String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    });
  });
}
function rodarPowerShell(script) {
  return new Promise((ok, falha) => {
    execFile('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8\n' + script], { windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: 30 * 60_000 },
    (erro, stdout) => {
      if (erro) return falha(new Error('Não consegui abrir a janela do Windows.'));
      ok(String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    });
  });
}
const DONA = "$dona = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false; WindowState='Minimized'}\n$dona.Show(); $dona.Hide()";

/** janela "Abrir": devolve a lista de caminhos ([] se cancelou). exts = ['.mp4', ...] (vazio = qualquer arquivo) */
export async function janelaArquivos({ titulo = 'Escolha o arquivo', exts = [], varios = false, nomeFiltro = 'Arquivos' } = {}) {
  if (MAC) {
    const tipos = exts.length ? ` of type {${exts.map((e) => asTexto(e.replace(/^\./, ''))).join(', ')}}` : '';
    return rodarAppleScript([
      `set r to choose file with prompt ${asTexto(titulo)}${tipos}${varios ? ' with multiple selections allowed' : ''}`,
      'if class of r is list then',
      '  set saida to ""',
      '  repeat with a in r', '    set saida to saida & POSIX path of a & linefeed', '  end repeat',
      '  return saida',
      'else', '  return POSIX path of r', 'end if',
    ]);
  }
  if (LINUX) {
    return rodarLinux(['--file-selection', '--title', titulo, ...(varios ? ['--multiple', '--separator', '\n'] : []),
      ...(exts.length ? ['--file-filter', `${nomeFiltro} | ${exts.map((e) => '*' + e).join(' ')}`] : [])]);
  }
  const filtro = exts.length ? `${nomeFiltro}|${exts.map((e) => '*' + e).join(';')}|Todos os arquivos|*.*` : 'Todos os arquivos|*.*';
  return rodarPowerShell(`Add-Type -AssemblyName System.Windows.Forms
${DONA}
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = '${titulo.replace(/'/g, "''")}'
$d.Filter = '${filtro.replace(/'/g, "''")}'
$d.Multiselect = $${varios ? 'true' : 'false'}
if ($d.ShowDialog($dona) -eq 'OK') { $d.FileNames | ForEach-Object { $_ } }`);
}
/** janela "Escolher pasta": devolve o caminho ou null */
export async function janelaPasta({ titulo = 'Escolha a pasta' } = {}) {
  let r;
  if (MAC) r = await rodarAppleScript([`POSIX path of (choose folder with prompt ${asTexto(titulo)})`]);
  else if (LINUX) r = await rodarLinux(['--file-selection', '--directory', '--title', titulo]);
  else r = await rodarPowerShell(`Add-Type -AssemblyName System.Windows.Forms
${DONA}
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = '${titulo.replace(/'/g, "''")}'
if ($d.ShowDialog($dona) -eq 'OK') { $d.SelectedPath }`);
  const p = r[0] || null;
  return p && p.length > 1 ? p.replace(/\/$/, '') : p;
}
/** versões síncronas (para scripts de terminal, como o atualizador) */
export function janelaPastaSync(titulo) {
  try {
    if (MAC) return execFileSync('osascript', ['-e', `POSIX path of (choose folder with prompt ${asTexto(titulo)})`], { encoding: 'utf8' }).trim().replace(/\/$/, '') || null;
    if (LINUX) return execFileSync('zenity', ['--file-selection', '--directory', '--title', titulo], { encoding: 'utf8' }).trim() || null;
    return execFileSync('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${titulo.replace(/'/g, "''")}'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`],
    { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
}
export function janelaArquivoSync(titulo, ext) {
  try {
    if (MAC) return execFileSync('osascript', ['-e', `POSIX path of (choose file with prompt ${asTexto(titulo)} of type {${asTexto(ext.replace(/^\./, ''))}})`], { encoding: 'utf8' }).trim() || null;
    if (LINUX) return execFileSync('zenity', ['--file-selection', '--title', titulo, '--file-filter', `*${ext}`], { encoding: 'utf8' }).trim() || null;
    return execFileSync('powershell.exe', ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = '${titulo.replace(/'/g, "''")}'; $d.Filter = 'Arquivo|*${ext}'; if ($d.ShowDialog() -eq 'OK') { $d.FileName }`],
    { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
}

// ------------------------------------------------------------------ cofre de senhas (tokens do YouTube)
// Windows: DPAPI (só abre na mesma conta do Windows). Mac: uma chave aleatória guardada no Chaveiro (Keychain) da conta
// + AES-256-GCM aqui no Node. Linux: a mesma ideia com o chaveiro do sistema (secret-tool / libsecret).
// A chave nunca vai na linha de comando (outros programas veriam): vai pela entrada padrão.
const SERVICO_CHAVE = 'VolktraEditor';

function chaveMac(conta) {
  const ler = spawnSync('security', ['find-generic-password', '-s', SERVICO_CHAVE, '-a', conta, '-w'], { encoding: 'utf8' });
  if (ler.status === 0 && /^[0-9a-f]{64}$/.test(ler.stdout.trim())) return Buffer.from(ler.stdout.trim(), 'hex');
  const nova = crypto.randomBytes(32).toString('hex');
  // "security -i" lê os comandos da entrada padrão: a chave não aparece na lista de processos
  const r = spawnSync('security', ['-i'], { input: `add-generic-password -U -s ${SERVICO_CHAVE} -a ${conta} -w ${nova}\n`, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('Não consegui guardar a chave no Chaveiro do macOS.');
  return Buffer.from(nova, 'hex');
}
function chaveLinux(conta) {
  const ler = spawnSync('secret-tool', ['lookup', 'servico', SERVICO_CHAVE, 'conta', conta], { encoding: 'utf8' });
  if (ler.error?.code === 'ENOENT') throw new Error('Instale o "secret-tool" (pacote libsecret-tools) para guardar as senhas com segurança.');
  if (ler.status === 0 && /^[0-9a-f]{64}$/.test(ler.stdout.trim())) return Buffer.from(ler.stdout.trim(), 'hex');
  const nova = crypto.randomBytes(32).toString('hex');
  const r = spawnSync('secret-tool', ['store', '--label', `VolktraEditor (${conta})`, 'servico', SERVICO_CHAVE, 'conta', conta], { input: nova, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('Não consegui guardar a chave no chaveiro do sistema.');
  return Buffer.from(nova, 'hex');
}
const MAGICO = Buffer.from('VKC1'); // arquivo cifrado pelo AES daqui (versão 1)
function aesCifrar(chave, dados, extra) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv); c.setAAD(Buffer.from(extra));
  const corpo = Buffer.concat([c.update(dados), c.final()]);
  return Buffer.concat([MAGICO, iv, c.getAuthTag(), corpo]);
}
function aesDecifrar(chave, buf, extra) {
  if (!buf.subarray(0, 4).equals(MAGICO)) throw new Error('arquivo de outro formato');
  const iv = buf.subarray(4, 16), tag = buf.subarray(16, 32);
  const d = crypto.createDecipheriv('aes-256-gcm', chave, iv); d.setAAD(Buffer.from(extra)); d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}
function dpapi(op, buffer, entropia) {
  const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$entrada = [Console]::In.ReadToEnd().Trim()
$bytes = [Convert]::FromBase64String($entrada)
$ent = [Text.Encoding]::UTF8.GetBytes('${entropia}')
$escopo = [Security.Cryptography.DataProtectionScope]::CurrentUser
$saida = [Security.Cryptography.ProtectedData]::${op}($bytes, $ent, $escopo)
[Console]::Out.Write([Convert]::ToBase64String($saida))
`;
  return new Promise((ok, falha) => {
    const p = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, maxBuffer: 20 * 1024 * 1024 }, (erro, stdout) => {
        if (erro) return falha(new Error(`Cofre do Windows falhou (${op === 'Protect' ? 'gravar' : 'ler'}).`));
        ok(Buffer.from(String(stdout).trim(), 'base64'));
      });
    p.stdin.end(buffer.toString('base64'));
  });
}
/** cifra/decifra os bytes do cofre (entropia = separa áreas diferentes, ex.: YouTube) */
export async function cofreCifrar(buffer, entropia) {
  if (WINDOWS) return dpapi('Protect', buffer, entropia);
  return aesCifrar(MAC ? chaveMac(entropia) : chaveLinux(entropia), buffer, entropia);
}
export async function cofreDecifrar(buffer, entropia) {
  if (WINDOWS) return dpapi('Unprotect', buffer, entropia);
  return aesDecifrar(MAC ? chaveMac(entropia) : chaveLinux(entropia), buffer, entropia);
}
export const NOME_COFRE = MAC ? 'Chaveiro do macOS' : LINUX ? 'chaveiro do sistema' : 'cofre do Windows';

// ------------------------------------------------------------------ fontes do sistema (Arial Black e Impact)
/** onde procurar as fontes da Microsoft que o programa copia para a biblioteca (não vão no pacote) */
export function pastasFontesSistema() {
  if (MAC) return ['/System/Library/Fonts/Supplemental', '/Library/Fonts', path.join(os.homedir(), 'Library', 'Fonts')];
  if (LINUX) return ['/usr/share/fonts/truetype/msttcorefonts', '/usr/share/fonts/msttcore', '/usr/share/fonts/TTF', path.join(os.homedir(), '.local', 'share', 'fonts'), path.join(os.homedir(), '.fonts')];
  return [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')];
}
/** acha um arquivo de fonte do sistema pelo nome (os nomes mudam: ariblk.ttf no Windows, "Arial Black.ttf" no Mac) */
export function acharFonteSistema(nomes) {
  for (const d of pastasFontesSistema()) {
    let arqs; try { arqs = fs.readdirSync(d); } catch { continue; }
    for (const n of nomes) { const a = arqs.find((f) => f.toLowerCase() === n.toLowerCase()); if (a) return path.join(d, a); }
  }
  return null;
}
