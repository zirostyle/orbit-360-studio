'use strict';
/**
 * vr-server.js — Orbit 360 Studio VR 스트리밍 서버
 *
 * 같은 와이파이의 Meta Quest(Quest Browser)가 접속해서, 지금 편집 중인
 * 360 영상을 헤드셋으로 바로 볼 수 있게 하는 내장 로컬 HTTP 서버입니다.
 *
 * 제공하는 것:
 *  - GET /           WebXR 360 비디오 뷰어 (A-Frame a-videosphere, CDN)
 *  - GET /video.mp4  현재 360 영상 파일 (HTTP Range 요청 지원 — 비디오 탐색에 필요)
 *
 * Electron에 의존하지 않는 순수 Node 모듈이라 `node --test`로 단위 테스트합니다.
 * 외부로 파일을 보내지 않습니다. LAN(0.0.0.0)에만 바인딩하고, 설정된
 * 영상 파일 하나만 서빙합니다. 디렉터리 목록은 없습니다.
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_PORT = 8080;
const MAX_PORT_TRIES = 20;
const VIEWER_PATH = '/';
const VIDEO_PATH = '/video.mp4';

/**
 * 이 컴퓨터의 LAN IPv4 주소를 찾습니다. 없으면 null.
 * 내부(loopback)·가상 인터페이스는 제외하고, 첫 번째 외부 IPv4를 씁니다.
 */
function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family !== 'IPv4') continue;
      if (info.internal) continue;
      if (/^(127\.|169\.254\.)/.test(info.address)) continue;
      return info.address;
    }
  }
  return null;
}

/**
 * Range 헤더를 파싱합니다.
 * @returns {{start:number,end:number}|null}  파싱 실패·범위 초과면 null
 */
function parseRange(rangeHeader, fileSize) {
  if (typeof rangeHeader !== 'string') return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!m) return null;
  const startStr = m[1];
  const endStr = m[2];
  if (startStr === '' && endStr === '') return null;
  let start;
  let end;
  if (startStr === '') {
    // suffix range: bytes=-N → 마지막 N바이트
    const suffix = parseInt(endStr, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = parseInt(startStr, 10);
    end = endStr === '' ? fileSize - 1 : parseInt(endStr, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  }
  if (start < 0 || end < start || start >= fileSize) return null;
  end = Math.min(end, fileSize - 1);
  return { start, end };
}

/**
 * Quest Browser용 WebXR 뷰어 페이지.
 * A-Frame을 CDN에서 불러옵니다. CDN에 닿지 않으면 안내 문구와
 * 일반 재생기(폴백)를 보여줍니다.
 */
function viewerHtml(fileName) {
  const safeName = String(fileName || '360 영상')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Orbit 360 Studio — VR 미리보기</title>
<script src="https://aframe.io/releases/1.5.0/aframe.min.js"></script>
<style>
  html, body { margin: 0; padding: 0; height: 100%; background: #101418; color: #eef0f2;
    font-family: -apple-system, "Segoe UI", sans-serif; }
  #vr-wrap, #fallback { height: 100%; }
  a-scene { width: 100%; height: 100%; display: block; }
  .hint { position: fixed; left: 12px; bottom: 12px; z-index: 10; max-width: 340px;
    background: rgba(0,0,0,0.65); border-radius: 12px; padding: 12px 14px;
    font-size: 14px; line-height: 1.6; }
  .hint b { color: #ffd166; }
  .hint .file { color: #9fb3c8; font-size: 12px; word-break: break-all; }
  #playOverlay { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 14px; background: rgba(0,0,0,0.55); }
  #playOverlay button { font-size: 20px; padding: 14px 28px; border: 0; border-radius: 999px;
    background: #ffd166; color: #201a05; font-weight: 700; cursor: pointer; }
  #playOverlay p { margin: 0; font-size: 14px; color: #dfe6ec; text-align: center; line-height: 1.6; }
  #fallback { display: none; padding: 24px; box-sizing: border-box; }
  #fallback.show { display: block; }
  #fallback h1 { font-size: 20px; margin: 0 0 10px; }
  #fallback p { font-size: 14px; line-height: 1.7; color: #c6d0d8; }
  #fallback video { width: 100%; max-width: 720px; border-radius: 12px; margin-top: 12px; }
</style>
</head>
<body>
<div id="vr-wrap">
  <a-scene embedded vr-mode-ui="enabled: true">
    <a-assets>
      <video id="vid" src="${VIDEO_PATH}" loop="true" crossorigin="anonymous" playsinline></video>
    </a-assets>
    <a-videosphere src="#vid" rotation="0 -90 0"></a-videosphere>
  </a-scene>
  <div class="hint">
    <b>Orbit 360 Studio — VR 미리보기</b><br />
    지금 보고 있는 영상: <span class="file">${safeName}</span><br />
    아래 <b>Enter VR</b> 버튼을 누르면 헤드셋으로 볼 수 있어요.
  </div>
  <div id="playOverlay">
    <button id="playBtn" type="button">▶ 영상 재생하기</button>
    <p>재생을 누른 뒤, 화면 오른쪽 아래 <b>Enter VR</b> 버튼을 눌러주세요.<br />
    고개를 돌리면 360°로 둘러볼 수 있어요.</p>
  </div>
</div>
<div id="fallback">
  <h1>VR 뷰어를 불러오지 못했어요</h1>
  <p>360 VR 화면을 만드는 A-Frame을 CDN(aframe.io)에서 가져오지 못했어요.
  퀘스트가 인터넷에 연결돼 있는지 확인하고, 이 페이지를 새로고침해 주세요.
  아래 일반 재생기로는 영상을 바로 볼 수 있어요.</p>
  <video src="${VIDEO_PATH}" controls playsinline></video>
</div>
<script>
(function () {
  var vid = document.getElementById('vid');
  var overlay = document.getElementById('playOverlay');
  var fallback = document.getElementById('fallback');
  var wrap = document.getElementById('vr-wrap');
  document.getElementById('playBtn').addEventListener('click', function () {
    var p = vid.play();
    if (p && p.catch) p.catch(function () {});
    overlay.style.display = 'none';
  });
  // CDN 로드 실패(A-Frame 없음) 감지 → 안내 + 일반 재생기 표시
  function checkAframe() {
    if (typeof window.AFRAME === 'undefined') {
      wrap.style.display = 'none';
      fallback.classList.add('show');
    }
  }
  window.addEventListener('load', function () { setTimeout(checkAframe, 2500); });
  setTimeout(checkAframe, 8000);
})();
</script>
</body>
</html>
`;
}

function listenOn(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

/**
 * VR 스트리밍 서버를 시작합니다.
 * @param {{filePath:string, port?:number}} opts
 * @returns {Promise<{port:number, url:string, lanUrl:string|null, lanIp:string|null, filePath:string, fileName:string, stop:()=>Promise<void>, isRunning:()=>boolean}>}
 */
async function startVrServer(opts) {
  const filePath = opts && opts.filePath;
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('VR로 볼 영상 파일 경로가 필요합니다');
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    throw new Error('영상 파일을 찾을 수 없어요: ' + filePath);
  }
  if (!stat.isFile()) throw new Error('영상 파일이 아닙니다: ' + filePath);
  const fileSize = stat.size;
  const fileName = path.basename(filePath);

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }
    if (urlPath === VIEWER_PATH) {
      const html = viewerHtml(fileName);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html),
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'GET') res.end(html);
      else res.end();
      return;
    }
    if (urlPath === VIDEO_PATH) {
      const range = parseRange(req.headers.range, fileSize);
      if (req.headers.range && !range) {
        res.writeHead(416, {
          'Content-Range': 'bytes */' + fileSize,
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes',
        });
        res.end();
        return;
      }
      if (range) {
        const { start, end } = range;
        const length = end - start + 1;
        res.writeHead(206, {
          'Content-Type': 'video/mp4',
          'Content-Length': length,
          'Content-Range': 'bytes ' + start + '-' + end + '/' + fileSize,
          'Accept-Ranges': 'bytes',
        });
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(filePath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': fileSize,
          'Accept-Ranges': 'bytes',
        });
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(filePath).pipe(res);
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const preferred = (opts && opts.port) || DEFAULT_PORT;
  let boundPort = null;
  let lastError = null;
  for (let p = preferred; p < preferred + MAX_PORT_TRIES; p++) {
    try {
      await listenOn(server, p, '0.0.0.0');
      boundPort = p;
      break;
    } catch (err) {
      lastError = err;
      if (err && err.code !== 'EADDRINUSE') throw err;
    }
  }
  if (!boundPort) {
    throw new Error('사용 가능한 포트를 찾지 못했어요: ' + (lastError ? lastError.message : ''));
  }

  const lanIp = getLanIp();
  const handle = {
    port: boundPort,
    url: 'http://localhost:' + boundPort + '/',
    lanUrl: lanIp ? 'http://' + lanIp + ':' + boundPort + '/' : null,
    lanIp,
    filePath,
    fileName,
    isRunning: () => server.listening,
    stop: () => new Promise((resolve) => {
      if (!server.listening) return resolve();
      server.close(() => resolve());
    }),
  };
  return handle;
}

module.exports = {
  DEFAULT_PORT,
  MAX_PORT_TRIES,
  VIEWER_PATH,
  VIDEO_PATH,
  getLanIp,
  parseRange,
  viewerHtml,
  startVrServer,
};
