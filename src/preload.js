'use strict';
/**
 * preload.js — 렌더러(편집 화면)에 안전하게 노출하는 API
 * contextIsolation이 켜져 있어, 렌더러는 window.instaApp으로만
 * 메인 프로세스와 이야기합니다.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('instaApp', {
  isDesktop: true,
  platform: process.platform,

  toolsStatus: () => ipcRenderer.invoke('tools:status'),
  openFiles: (opts) => ipcRenderer.invoke('dialog:open-files', opts || {}),
  saveFile: (opts) => ipcRenderer.invoke('dialog:save-file', opts || {}),
  openPath: (filePath) => ipcRenderer.invoke('shell:open-path', filePath),
  appPaths: () => ipcRenderer.invoke('app:paths'),

  insvInfo: (filePath) => ipcRenderer.invoke('insv:info', filePath),
  probeMedia: (filePath) => ipcRenderer.invoke('media:probe', filePath),

  convertInsv: (args) => ipcRenderer.invoke('convert:insv', args),
  cancelConvert: (id) => ipcRenderer.invoke('convert:cancel', id),
  reencodeExport: (args) => ipcRenderer.invoke('export:reencode', args),
  saveRawExport: (filePath, data) => ipcRenderer.invoke('export:save-raw', { filePath, data }),
  writeTemp: (data, ext) => ipcRenderer.invoke('export:write-temp', { data, ext }),

  saveProject: (filePath, data) => ipcRenderer.invoke('project:save', { filePath, data }),
  loadProject: (filePath) => ipcRenderer.invoke('project:load', filePath),
  checkProjectFiles: (data) => ipcRenderer.invoke('project:check-files', data),

  // VR 스트리밍 (Meta Quest) — 메인 프로세스의 내장 로컬 서버
  vrStart: (filePath) => ipcRenderer.invoke('vr:start', { filePath }),
  vrStop: () => ipcRenderer.invoke('vr:stop'),
  vrStatus: () => ipcRenderer.invoke('vr:status'),
  openProject: async () => {
    const paths = await ipcRenderer.invoke('dialog:open-files', {
      title: '프로젝트 열기',
      filters: [{ name: 'Orbit 360 Studio 프로젝트', extensions: ['insta360proj'] }],
    });
    return paths && paths.length ? paths[0] : null;
  },

  // 메뉴 (메인 프로세스에서 보내는 액션)
  onMenu: (listener) => {
    const channels = {
      'menu:open-insv': 'open-insv',
      'menu:open-360-mp4': 'open-360-mp4',
      'menu:add-phone-video': 'add-phone-video',
      'menu:save-project': 'save-project',
      'menu:open-project': 'open-project',
      'menu:export': 'export',
      'menu:show-setup-help': 'show-setup-help',
    };
    const unsubs = Object.keys(channels).map((ch) => {
      const wrapped = () => listener(channels[ch]);
      ipcRenderer.on(ch, wrapped);
      return () => ipcRenderer.removeListener(ch, wrapped);
    });
    return () => unsubs.forEach((u) => u());
  },
  // 변환 진행률
  onConvertProgress: (listener) => {
    const wrapped = (_e, payload) => listener(payload);
    ipcRenderer.on('convert:progress', wrapped);
    return () => ipcRenderer.removeListener('convert:progress', wrapped);
  },

  // 메인 → 렌더러 이벤트
  on: (channel, listener) => {
    const allowed = [
      'convert:started', 'convert:progress', 'convert:done', 'convert:error',
      'export:progress', 'export:done', 'export:error',
      'menu:open-insv', 'menu:open-360-mp4', 'menu:add-phone-video', 'menu:save-project',
      'menu:open-project', 'menu:export', 'menu:show-setup-help',
    ];
    if (!allowed.includes(channel)) return () => {};
    const wrapped = (_e, payload) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
});
