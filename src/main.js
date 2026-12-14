'use strict';
/**
 * main.js — Orbit 360 Studio (Mac 데스크톱) 메인 프로세스
 *
 * 역할:
 *  - 창 띄우기, 한국어 메뉴
 *  - 범용 360 MP4 바로 열기 + .insv 열기 → insta360-stitch로 360 파노라마 MP4 변환 (진행률·취소·배치)
 *  - ffprobe로 영상 정보 읽기
 *  - 내보내기 재인코딩 (ffmpeg, 1080/4K × 비율 4종)
 *  - 프로젝트 저장/불러오기 대화상자
 *  - VR 스트리밍 서버 (Meta Quest가 같은 와이파이에서 360 영상을 헤드셋으로 확인)
 *
 * 렌더러(편집 화면)는 src/renderer/ 입니다. 웹 앱의 편집 화면을
 * 데스크톱에 맞게 확장한 것입니다.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const QRCode = require('qrcode');
const convert = require('./convert');
const project = require('./project');
const vrServer = require('./vr-server');

const isDev = process.argv.includes('--dev');
let mainWindow = null;
/** 실행 중인 변환 작업: id -> { controller } */
const runningJobs = new Map();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: 'Orbit 360 Studio',
    backgroundColor: '#eef0f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function buildMenu() {
  const template = [
    {
      label: '파일',
      submenu: [
        { label: '원본 파일 열기 (.insv)…', accelerator: 'CmdOrCtrl+O', click: () => send('menu:open-insv') },
        { label: '360 MP4 바로 열기…', accelerator: 'CmdOrCtrl+Shift+M', click: () => send('menu:open-360-mp4') },
        { label: '폰 영상 추가…', accelerator: 'CmdOrCtrl+Shift+O', click: () => send('menu:add-phone-video') },
        { type: 'separator' },
        { label: '프로젝트 저장…', accelerator: 'CmdOrCtrl+S', click: () => send('menu:save-project') },
        { label: '프로젝트 열기…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('menu:open-project') },
        { type: 'separator' },
        { label: '내보내기…', accelerator: 'CmdOrCtrl+E', click: () => send('menu:export') },
        { type: 'separator' },
        { role: 'quit', label: '종료' },
      ],
    },
    {
      label: '편집',
      submenu: [
        { role: 'undo', label: '실행 취소' },
        { role: 'redo', label: '다시 실행' },
        { type: 'separator' },
        { role: 'cut', label: '잘라내기' },
        { role: 'copy', label: '복사' },
        { role: 'paste', label: '붙여넣기' },
        { role: 'selectAll', label: '모두 선택' },
      ],
    },
    {
      label: '보기',
      submenu: [
        { role: 'reload', label: '새로고침' },
        { role: 'toggleDevTools', label: '개발자 도구' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '전체 화면' },
      ],
    },
    {
      label: '도움말',
      submenu: [
        { label: '설치 안내 보기', click: () => send('menu:show-setup-help') },
        { label: '변환된 영상 폴더 열기', click: () => shell.openPath(convert.convertedDir(app.getPath('userData'))) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC: 도구 상태 ----------
ipcMain.handle('tools:status', async () => {
  const status = await convert.checkTools();
  const versions = {};
  if (status['insta360-stitch'].ok) versions['insta360-stitch'] = await convert.toolVersion('insta360-stitch', ['--version']);
  if (status.ffmpeg.ok) versions.ffmpeg = await convert.toolVersion('ffmpeg', ['-version']);
  if (status.ffprobe.ok) versions.ffprobe = await convert.toolVersion('ffprobe', ['-version']);
  return { status, versions, platform: process.platform };
});

// ---------- IPC: 파일 대화상자 ----------
ipcMain.handle('dialog:open-files', async (_e, opts) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || '파일 선택',
    properties: opts.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: opts.filters || [{ name: '모든 파일', extensions: ['*'] }],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('dialog:save-file', async (_e, opts) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: opts.title || '저장',
    defaultPath: opts.defaultPath || '',
    filters: opts.filters || [{ name: '모든 파일', extensions: ['*'] }],
  });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('shell:open-path', async (_e, filePath) => shell.openPath(filePath));
ipcMain.handle('app:paths', async () => ({
  userData: app.getPath('userData'),
  convertedDir: convert.convertedDir(app.getPath('userData')),
  tmpDir: convert.tmpDir(),
}));

// ---------- IPC: .insv 정보 ----------
ipcMain.handle('insv:info', async (_e, filePath) => {
  const info = await convert.insvInfo(filePath);
  let media = null;
  try { media = await convert.probeMedia(filePath); } catch (err) { /* .insv는 ffprobe가 못 읽을 수 있음 */ }
  return { info, media };
});

ipcMain.handle('media:probe', async (_e, filePath) => convert.probeMedia(filePath));

// ---------- IPC: 변환 ----------
function jobId() {
  return `job-${Date.now().toString(36)}-${Math.floor(Math.random() * 10000)}`;
}

ipcMain.handle('convert:insv', async (_e, args) => {
  const id = jobId();
  const controller = new AbortController();
  runningJobs.set(id, controller);
  const outDir = convert.convertedDir(app.getPath('userData'));
  const base = path.basename(args.inputPath).replace(/\.(insv|insp)$/i, '');
  const outputPath = args.outputPath || path.join(outDir, `${base}_stitched.mp4`);
  send('convert:started', { id, inputPath: args.inputPath, outputPath });
  try {
    const ext = path.extname(args.inputPath).toLowerCase();
    if (ext === '.insp') {
      const out = outputPath.replace(/\.mp4$/i, '.jpg');
      await convert.convertPhoto(args.inputPath, out, {
        signal: controller.signal,
        onProgress: (p) => send('convert:progress', { id, inputPath: args.inputPath, ...p }),
      });
      send('convert:done', { id, inputPath: args.inputPath, outputPath: out });
      return { id, outputPath: out };
    }
    await convert.convertInsv(args.inputPath, outputPath, {
      width: args.width,
      preset: args.preset,
      quality: args.quality,
      stabilization: args.stabilization || 'lock',
      start: args.start,
      end: args.end,
      noSeamFlow: args.noSeamFlow,
      signal: controller.signal,
      onProgress: (p) => send('convert:progress', { id, inputPath: args.inputPath, ...p }),
    });
    send('convert:done', { id, inputPath: args.inputPath, outputPath });
    return { id, outputPath };
  } catch (err) {
    const cancelled = err && (err.code === 'cancelled' || /cancelled/i.test(err.message));
    send('convert:error', { id, inputPath: args.inputPath, cancelled, message: err.message });
    throw err;
  } finally {
    runningJobs.delete(id);
  }
});

ipcMain.handle('convert:cancel', async (_e, id) => {
  const controller = runningJobs.get(id);
  if (controller) {
    controller.abort();
    return true;
  }
  return false;
});

// ---------- IPC: 내보내기 재인코딩 ----------
ipcMain.handle('export:reencode', async (_e, args) => {
  // args: { inputPath, outputPath, ratio, quality, durationSec }
  const id = jobId();
  const controller = new AbortController();
  runningJobs.set(id, controller);
  try {
    const result = await convert.reencodeExport(args.inputPath, args.outputPath, args.ratio, args.quality, {
      durationSec: args.durationSec || 0,
      signal: controller.signal,
      onProgress: (p) => send('export:progress', { id, ...p }),
    });
    send('export:done', { id, ...result });
    return result;
  } catch (err) {
    send('export:error', { id, message: err.message });
    throw err;
  } finally {
    runningJobs.delete(id);
  }
});

// ---------- IPC: 내보내기 원본 저장 (ffmpeg이 없을 때 대체 경로) ----------
ipcMain.handle('export:save-raw', async (_e, { filePath, data }) => {
  fs.writeFileSync(filePath, Buffer.from(data));
  return filePath;
});

// ---------- IPC: 내보내기 임시 파일 (재인코딩 입력용) ----------
ipcMain.handle('export:write-temp', async (_e, { data, ext }) => {
  const dir = convert.tmpDir();
  const filePath = path.join(dir, `export-${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext || 'mp4'}`);
  fs.writeFileSync(filePath, Buffer.from(data));
  return filePath;
});

// ---------- IPC: 프로젝트 ----------
ipcMain.handle('project:save', async (_e, { filePath, data }) => {
  // 렌더러에서 JSON 문자열로 오므로 객체로 바꿔 검증합니다.
  const obj = typeof data === 'string' ? JSON.parse(data) : data;
  const validated = project.validateProject(obj);
  project.saveProjectFile(filePath, validated);
  return filePath;
});

ipcMain.handle('project:load', async (_e, filePath) => project.loadProjectFile(filePath));

// 렌더러에서 경로 목록(문자열 배열)을 받으면 각 파일이 있는지 확인합니다.
ipcMain.handle('project:check-files', async (_e, paths) => {
  const list = Array.isArray(paths) ? paths : [];
  return list.map((p) => ({ path: p, exists: Boolean(p) && fs.existsSync(p) }));
});

// ---------- IPC: VR 스트리밍 (Meta Quest) ----------
/** 실행 중인 VR 서버 핸들 (없으면 null) */
let vrHandle = null;

function vrStatusPayload() {
  if (!vrHandle) return { running: false, url: null, lanUrl: null, port: null, fileName: null, qrDataUrl: null };
  return {
    running: true,
    url: vrHandle.url,
    lanUrl: vrHandle.lanUrl,
    port: vrHandle.port,
    fileName: vrHandle.fileName,
    qrDataUrl: vrHandle.qrDataUrl || null,
  };
}

ipcMain.handle('vr:start', async (_e, args) => {
  const filePath = args && args.filePath;
  if (!filePath) throw new Error('VR로 볼 360 영상 파일을 먼저 열어주세요');
  if (vrHandle) {
    try { await vrHandle.stop(); } catch (err) { /* 이미 멈춘 경우 */ }
    vrHandle = null;
  }
  const handle = await vrServer.startVrServer({ filePath, port: 8080 });
  // QR 코드는 퀘스트가 접속할 LAN 주소로 만듭니다. LAN 주소가 없으면 localhost 주소로 만듭니다.
  const qrTarget = handle.lanUrl || handle.url;
  let qrDataUrl = null;
  try {
    qrDataUrl = await QRCode.toDataURL(qrTarget, { width: 220, margin: 1 });
  } catch (err) { /* QR 생성 실패해도 서버는 동작합니다 */ }
  handle.qrDataUrl = qrDataUrl;
  vrHandle = handle;
  return vrStatusPayload();
});

ipcMain.handle('vr:stop', async () => {
  if (vrHandle) {
    try { await vrHandle.stop(); } catch (err) { /* 이미 멈춘 경우 */ }
    vrHandle = null;
  }
  return vrStatusPayload();
});

ipcMain.handle('vr:status', async () => vrStatusPayload());

// ---------- 앱 시작 ----------
const SMOKE_TEST = process.argv.includes('--smoke-test');
const SMOKE_OUT = (() => {
  const arg = process.argv.find((a) => a.startsWith('--smoke-out='));
  return arg ? arg.slice('--smoke-out='.length) : null;
})();

async function runSmokeTest() {
  // 헤드리스 스모크 테스트: 창이 뜨고, 렌더러가 에러 없이 초기화됐는지 확인한다.
  // 실제 .insv 파일이나 맥이 없어도 돌아간다. 결과는 JSON 파일로 남긴다.
  const errors = [];
  const win = mainWindow;
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level === 2) {
      // SwiftShader 소프트웨어 렌더링의 성능 안내(GL Driver Message)는 앱 오류가 아니므로 제외
      if (/GL Driver Message|GPU stall/.test(message)) return;
      errors.push(`console error: ${message} (${sourceId}:${line})`);
    }
  });
  win.webContents.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  win.webContents.on('render-process-gone', (_e, details) => errors.push(`render-process-gone: ${details.reason}`));
  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  await new Promise((r) => setTimeout(r, 4000));
  let checks = {};
  try {
    checks = await win.webContents.executeJavaScript(`(() => {
      const step1 = document.querySelector('#stepsBar li[data-step="1"]');
      return {
        title: document.title,
        hasGlCanvas: !!document.getElementById('glcanvas'),
        hasStage: !!document.getElementById('stage'),
        hasTimeline: !!document.getElementById('timelineStrip'),
        step1Active: step1 ? step1.classList.contains('active') : false,
        toolStatusShown: !document.getElementById('toolStatus').hidden,
        toolStatusTitle: document.getElementById('toolStatusTitle').textContent,
        isDesktop: !!(window.instaApp && window.instaApp.isDesktop),
        clipCount: document.querySelectorAll('.tl-clip').length,
      };
    })()`);
  } catch (err) {
    errors.push(`executeJavaScript 실패: ${err.message}`);
  }
  const failed = [];
  if (!checks.hasGlCanvas) failed.push('glcanvas 없음');
  if (!checks.step1Active) failed.push('1단계가 활성화되지 않음');
  if (!checks.isDesktop) failed.push('window.instaApp 없음');
  const result = { ok: errors.length === 0 && failed.length === 0, errors, failed, checks };
  const outPath = SMOKE_OUT || require('node:os').tmpdir() + '/orbit360-smoke.json';
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8');
  console.log('[smoke]', JSON.stringify(result));
  app.exit(result.ok ? 0 : 1);
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  if (SMOKE_TEST) runSmokeTest();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (vrHandle) {
    const h = vrHandle;
    vrHandle = null;
    h.stop().catch(() => {});
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (vrHandle) {
    const h = vrHandle;
    vrHandle = null;
    h.stop().catch(() => {});
  }
});
