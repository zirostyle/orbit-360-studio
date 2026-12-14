'use strict';
/**
 * convert.js — .insv 변환·도구 확인·내보내기 재인코딩 (Electron 메인 프로세스용)
 *
 * 사용하는 외부 도구 (별도 설치):
 *  - insta360-stitch : https://github.com/rgryta/insta360-stitch (0.0.3 기준)
 *      설치: cargo install insta360-stitch-cli  또는 GitHub 릴리스 바이너리
 *      명령: insta360-stitch video <입력.insv> <출력.mp4> --preset veryfast
 *            --width <픽셀> --stabilization lock --start <초> --end <초>
 *  - ffmpeg / ffprobe : brew install ffmpeg
 *
 * 이 파일은 Electron에 의존하지 않습니다. tests/test-convert.js에서
 * 가짜 바이너리로 동작을 검증합니다.
 */
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TOOL_NAMES = ['insta360-stitch', 'ffmpeg', 'ffprobe'];

// macOS GUI launches may omit Homebrew. Windows uses Path and .exe files.
const EXTRA_PATHS = ['/opt/homebrew/bin', '/usr/local/bin', '/opt/homebrew/sbin'];
function pathKey(env) {
  return process.platform === 'win32'
    ? Object.keys(env).find((key) => key.toLowerCase() === 'path') || 'Path'
    : 'PATH';
}

function withBrewPath(env) {
  const e = { ...env };
  if (process.platform !== 'darwin') return e;
  const parts = (e.PATH || '').split(path.delimiter).filter(Boolean);
  for (const p of EXTRA_PATHS) if (!parts.includes(p)) parts.push(p);
  e.PATH = parts.join(path.delimiter);
  return e;
}

function windowsTool(name, env) {
  const file = name.toLowerCase().endsWith('.exe') ? name : name + '.exe';
  for (const entry of String(env[pathKey(env)] || '').split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, file);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* try next PATH entry */ }
  }
  return null;
}

function which(name, env) {
  if (process.platform === 'win32') return Promise.resolve(windowsTool(name, env));
  return new Promise((resolve) => {
    execFile('which', [name], { env }, (err, stdout) => {
      if (err) return resolve(null);
      const p = String(stdout || '').trim().split('\n')[0];
      resolve(p || null);
    });
  });
}

function command(bin, args, env) {
  // Test fixtures use the running Node executable with a JS script argument.
  if (Array.isArray(bin)) return [bin[0], [...bin.slice(1), ...args]];
  if (process.platform === 'win32' && TOOL_NAMES.includes(bin)) {
    const found = windowsTool(bin, env);
    if (!found) throw new Error(`'${bin}.exe'을 찾지 못했습니다. 설치 후 PATH에 추가하고 앱을 다시 시작해 주세요.`);
    return [found, args];
  }
  return [bin, args];
}

function execTool(bin, args, opts, callback) {
  try {
    const env = withBrewPath(process.env);
    const [file, argv] = command(bin, args, env);
    execFile(file, argv, { ...opts, env, windowsHide: true }, callback);
  } catch (err) {
    callback(err);
  }
}

/** 설치된 도구들의 상태를 확인합니다. { name: { ok, path } } */
async function checkTools(env = process.env) {
  const searchEnv = withBrewPath(env);
  const out = {};
  for (const name of TOOL_NAMES) {
    const p = await which(name, searchEnv);
    out[name] = { ok: Boolean(p), path: p };
  }
  return out;
}

/** 도구 버전 한 줄 (없으면 null) */
function toolVersion(bin, args) {
  return new Promise((resolve) => {
    execTool(bin, args, { timeout: 15000 }, (err, stdout, stderr) => {
      if (err) return resolve(null);
      const line = String(stdout || stderr || '').split('\n').find((l) => l.trim());
      resolve(line ? line.trim().slice(0, 120) : null);
    });
  });
}

/**
 * 진행률 파싱: stderr/stdout 한 줄에서 백분율이나 ffmpeg time= 을 찾습니다.
 * insta360-stitch의 진행 출력 형식은 버전에 따라 달라질 수 있어,
 * 못 찾으면 null을 돌려주고 호출자가 경과 시간으로 대체 표시합니다.
 */
function parseProgress(line, durationSec) {
  if (!line) return null;
  const pct = line.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) return { percent: Math.min(100, parseFloat(pct[1])), detail: line.trim().slice(0, 160) };
  const tm = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (tm && durationSec > 0) {
    const sec = (+tm[1]) * 3600 + (+tm[2]) * 60 + parseFloat(tm[3]);
    return { percent: Math.min(100, (sec / durationSec) * 100), detail: line.trim().slice(0, 160) };
  }
  const frame = line.match(/frame=\s*(\d+)/);
  if (frame) return { percent: null, detail: line.trim().slice(0, 160) };
  return null;
}

/**
 * .insv 1개를 360 파노라마 MP4로 변환합니다.
 * opts: { width, preset, stabilization, start, end, quality ('fast'|'normal'),
 *         onProgress({percent, stage, detail}), signal (AbortSignal) }
 * 완료 시 출력 파일 경로를 돌려줍니다. 취소되면 'cancelled' 에러를 던집니다.
 */
function convertInsv(inputPath, outputPath, opts = {}) {
  const bin = opts.stitchBin || 'insta360-stitch';
  const args = ['video', inputPath, outputPath];
  // 화질: 빠르게 = 작은 폭 + ultrafast, 보통 = 지정 폭 + veryfast
  const width = opts.width || (opts.quality === '1080' ? 3840 : 7680);
  args.push('--width', String(width));
  args.push('--preset', opts.quality === 'fast' ? 'ultrafast' : 'veryfast');
  args.push('--stabilization', opts.stabilization || 'lock');
  if (typeof opts.start === 'number' && opts.start > 0) args.push('--start', String(opts.start));
  if (typeof opts.end === 'number' && opts.end > 0) args.push('--end', String(opts.end));
  if (opts.noSeamFlow) args.push('--no-seam-flow');
  if (opts.threads) args.push('--threads', String(opts.threads));

  return runProcess(bin, args, {
    onProgress: opts.onProgress,
    durationSec: opts.durationSec || 0,
    signal: opts.signal,
    stage: '스티칭 중',
  }).then(() => outputPath);
}

/** .insp 사진 1장을 360 JPG로 변환합니다. */
function convertPhoto(inputPath, outputPath, opts = {}) {
  const bin = opts.stitchBin || 'insta360-stitch';
  return runProcess(bin, ['photo', inputPath, outputPath], {
    onProgress: opts.onProgress,
    signal: opts.signal,
    stage: '사진 스티칭 중',
  }).then(() => outputPath);
}

/** insta360-stitch info — .insv/.insp 트레일러 정보를 JSON으로 읽습니다. */
function insvInfo(inputPath, opts = {}) {
  const bin = opts.stitchBin || 'insta360-stitch';
  return new Promise((resolve, reject) => {
    execTool(bin, ['info', inputPath], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`insta360-stitch info 실패: ${String(stderr || err.message).slice(0, 300)}`));
      try {
        resolve(JSON.parse(String(stdout)));
      } catch (e) {
        reject(new Error(`info 결과를 JSON으로 읽지 못했습니다: ${e.message}`));
      }
    });
  });
}

/** ffprobe로 영상/음성 정보를 읽습니다. { duration, width, height, fps, hasAudio } */
function probeMedia(filePath, opts = {}) {
  const bin = opts.ffprobeBin || 'ffprobe';
  const args = ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath];
  return new Promise((resolve, reject) => {
    execTool(bin, args, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`ffprobe 실패: ${String(stderr || err.message).slice(0, 300)}`));
      try {
        const j = JSON.parse(String(stdout));
        const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
        const a = (j.streams || []).find((s) => s.codec_type === 'audio');
        const fpsParts = String(v.avg_frame_rate || '0/1').split('/');
        const fps = fpsParts[1] && +fpsParts[1] ? (+fpsParts[0]) / (+fpsParts[1]) : 0;
        resolve({
          duration: parseFloat((j.format && j.format.duration) || v.duration || 0) || 0,
          width: v.width || 0,
          height: v.height || 0,
          fps: Number.isFinite(fps) ? Math.round(fps * 100) / 100 : 0,
          hasAudio: Boolean(a),
          codec: v.codec_name || '',
        });
      } catch (e) {
        reject(new Error(`ffprobe 결과를 읽지 못했습니다: ${e.message}`));
      }
    });
  });
}

/**
 * 내보내기 재인코딩: 녹화된 영상(웹에서 온 MP4/WebM)을
 * 고른 비율·화질(1080/4K)에 맞는 H.264 MP4로 바꿉니다.
 * ratio: '9:16' | '16:9' | '1:1' | '4:5', quality: '1080' | '4k'
 * 1080 = 짧은 변 1080 (가로 1920x1080 / 세로 1080x1920), 4K = 짧은 변 2160.
 */
function targetSize(ratio, quality) {
  // '1080' = 짧은 변 1080 (가로 1920x1080, 세로 1080x1920), '4K' = 짧은 변 2160.
  const shortSide = String(quality || '').toLowerCase() === '4k' ? 2160 : 1080;
  const [w, h] = ratio.split(':').map(Number);
  if (w >= h) return { width: Math.round((shortSide * w) / h / 2) * 2, height: shortSide };
  return { width: shortSide, height: Math.round((shortSide * h) / w / 2) * 2 };
}

function reencodeExport(inputPath, outputPath, ratio, quality, opts = {}) {
  const { width, height } = targetSize(ratio, quality);
  const bin = opts.ffmpegBin || 'ffmpeg';
  const args = [
    '-y', '-i', inputPath,
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(quality || '').toLowerCase() === '4k' ? '20' : '19',
    '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart',
    outputPath,
  ];
  return runProcess(bin, args, {
    onProgress: opts.onProgress,
    durationSec: opts.durationSec || 0,
    signal: opts.signal,
    stage: '내보내기 인코딩 중',
  }).then(() => ({ outputPath, width, height }));
}

/** 자식 프로세스 실행 + 진행률 이벤트. 공통 헬퍼. */
function runProcess(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const env = withBrewPath(process.env);
    const [file, argv] = command(bin, args, env);
    const child = spawn(file, argv, { env, windowsHide: true });
    let settled = false;
    let lastErr = '';
    const startedAt = Date.now();
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };
    if (opts.signal) {
      if (opts.signal.aborted) {
        child.kill('SIGTERM');
        return finish(Object.assign(new Error('cancelled'), { code: 'cancelled' }));
      }
      opts.signal.addEventListener('abort', () => {
        child.kill('SIGTERM');
        setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* 이미 종료됨 */ } }, 3000);
        finish(Object.assign(new Error('cancelled'), { code: 'cancelled' }));
      }, { once: true });
    }
    const onLine = (chunk) => {
      const text = String(chunk);
      lastErr += text.slice(-2000);
      for (const line of text.split(/\r?\n/)) {
        const p = parseProgress(line, opts.durationSec);
        if (p && opts.onProgress) {
          opts.onProgress({
            percent: p.percent,
            stage: opts.stage || '작업 중',
            detail: p.detail,
            elapsedSec: Math.round((Date.now() - startedAt) / 1000),
          });
        }
      }
    };
    child.stdout.on('data', onLine);
    child.stderr.on('data', onLine);
    child.on('error', (err) => finish(new Error(`'${bin}'을 실행하지 못했습니다: ${err.message}. 도구가 설치돼 있고 PATH에 추가돼 있는지 확인해 주세요.`)));
    child.on('close', (code) => {
      if (code === 0) {
        if (opts.onProgress) opts.onProgress({ percent: 100, stage: opts.stage || '작업 중', detail: '완료', elapsedSec: Math.round((Date.now() - startedAt) / 1000) });
        finish(null);
      } else {
        finish(new Error(`'${bin}'이(가) 코드 ${code}(으)로 끝났습니다.\n${lastErr.slice(-800)}`));
      }
    });
  });
}

/** 변환된 파일 저장 폴더 (앱 데이터 폴더 아래). 없으면 만듭니다. */
function convertedDir(appDataPath) {
  const dir = path.join(appDataPath, 'Orbit 360 Studio', '변환된 영상');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 임시 파일 폴더 */
function tmpDir() {
  const dir = path.join(os.tmpdir(), 'orbit-360-studio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = {
  TOOL_NAMES,
  checkTools,
  toolVersion,
  parseProgress,
  convertInsv,
  convertPhoto,
  insvInfo,
  probeMedia,
  targetSize,
  reencodeExport,
  convertedDir,
  tmpDir,
  withBrewPath,
};
