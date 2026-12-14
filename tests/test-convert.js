'use strict';
/**
 * tests/test-convert.js — convert.js 단위 테스트
 * 가짜 insta360-stitch / ffprobe / ffmpeg 바이너리로 동작을 검증합니다.
 * 실제 .insv 파일이나 맥이 필요 없습니다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const convert = require('../src/convert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'insta360-test-'));

function writeFakeBin(name, body) {
  const p = path.join(tmp, name + '.js');
  fs.writeFileSync(p, body);
  return [process.execPath, p];
}

// 가짜 insta360-stitch: 인자를 로그에 남기고, video/photo면 출력 파일을 만든다.
const fakeStitch = writeFakeBin('fake-stitch', `
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');
if (args[0] === 'info') {
  console.log(JSON.stringify({ file: args[1], duration: 12.5, width: 5760, height: 2880 }));
  process.exit(0);
}
if (args[0] === 'video' || args[0] === 'photo') {
  process.stderr.write('converting... 42%\\n');
  process.stderr.write('converting... 100%\\n');
  const out = args[2]; // video|photo <입력> <출력> ...옵션
  fs.mkdirSync(require('path').dirname(out), { recursive: true });
  fs.writeFileSync(out, 'FAKE-STITCHED');
  process.exit(0);
}
process.exit(1);
`);

// 오래 걸리는 가짜 바이너리 (취소 테스트용)
const fakeSlow = writeFakeBin('fake-slow', `
setTimeout(() => { process.exit(0); }, 30000);
`);

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

test('parseProgress: %와 ffmpeg time=을 읽는다', () => {
  assert.deepEqual(convert.parseProgress('  42.5% done', 0).percent, 42.5);
  const p = convert.parseProgress('frame=  150 fps=30 time=00:00:05.00 bitrate=100k', 10);
  assert.equal(p.percent, 50);
  assert.equal(convert.parseProgress('아무 말', 10), null);
});

test('targetSize: 비율·화질별 목표 크기', () => {
  assert.deepEqual(convert.targetSize('9:16', '1080'), { width: 1080, height: 1920 });
  assert.deepEqual(convert.targetSize('9:16', '4K'), { width: 2160, height: 3840 });
  assert.deepEqual(convert.targetSize('16:9', '4k'), { width: 3840, height: 2160 });
  assert.deepEqual(convert.targetSize('1:1', '1080'), { width: 1080, height: 1080 });
  assert.deepEqual(convert.targetSize('4:5', '1080'), { width: 1080, height: 1350 });
  assert.deepEqual(convert.targetSize('4:5', '4K'), { width: 2160, height: 2700 });
});

test('convertInsv: 가짜 바이너리로 명령·출력·진행률을 검증한다', async () => {
  const log = path.join(tmp, 'stitch.log');
  process.env.FAKE_LOG = log;
  const input = path.join(tmp, 'VID_0001.insv');
  fs.writeFileSync(input, 'fake-insv');
  const out = path.join(tmp, 'out', 'VID_0001_stitched.mp4');
  const seen = [];
  const result = await convert.convertInsv(input, out, {
    stitchBin: fakeStitch,
    width: 3840,
    stabilization: 'lock',
    onProgress: (p) => seen.push(p),
  });
  assert.equal(result, out);
  assert.equal(fs.readFileSync(out, 'utf8'), 'FAKE-STITCHED');
  const logged = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  assert.equal(logged[0], 'video');
  assert.equal(logged[1], input);
  assert.equal(logged[2], out);
  assert.ok(logged.includes('--width') && logged.includes('3840'));
  assert.ok(logged.includes('--stabilization') && logged.includes('lock'));
  assert.ok(seen.some((p) => p.percent === 42), '42% 진행률이 보여야 함');
  assert.ok(seen.some((p) => p.percent === 100), '100% 진행률이 보여야 함');
});

test('convertInsv: trim(start/end)이 --start/--end로 전달된다', async () => {
  const log = path.join(tmp, 'stitch-trim.log');
  process.env.FAKE_LOG = log;
  const input = path.join(tmp, 'VID_0002.insv');
  fs.writeFileSync(input, 'fake-insv');
  const out = path.join(tmp, 'out2.mp4');
  await convert.convertInsv(input, out, { stitchBin: fakeStitch, start: 2, end: 8 });
  const logged = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  assert.ok(logged.includes('--start') && logged.includes('2'));
  assert.ok(logged.includes('--end') && logged.includes('8'));
});

test('convertInsv: 취소하면 cancelled 에러가 난다', async () => {
  const controller = new AbortController();
  const p = convert.convertInsv(path.join(tmp, 'x.insv'), path.join(tmp, 'x.mp4'), {
    stitchBin: fakeSlow,
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 300);
  await assert.rejects(p, (err) => err.code === 'cancelled' || /cancelled/i.test(err.message));
});

test('insvInfo: 가짜 info JSON을 읽는다', async () => {
  const info = await convert.insvInfo(path.join(tmp, 'VID_0001.insv'), { stitchBin: fakeStitch });
  assert.equal(info.duration, 12.5);
  assert.equal(info.width, 5760);
});

test('probeMedia + reencodeExport: 실제 ffmpeg으로 작은 영상을 읽고 다시 인코딩한다', async (t) => {
  // ffmpeg이 없으면 이 테스트는 건너뜁니다 (맥에서는 설치됨).
  const tools = await convert.checkTools();
  if (!tools.ffmpeg.ok || !tools.ffprobe.ok) {
    assert.notEqual(process.env.ORBIT_REQUIRE_FFMPEG, '1', 'FFmpeg and FFprobe must be available for CI');
    t.skip('ffmpeg/ffprobe가 없어 건너뜀');
    return;
  }
  const src = path.join(tmp, 'src.mp4');
  await run(tools.ffmpeg.path, ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=30', '-pix_fmt', 'yuv420p', src]);
  const media = await convert.probeMedia(src);
  assert.ok(media.duration >= 1.9 && media.duration <= 2.1, '길이 약 2초');
  assert.equal(media.width, 640);
  assert.equal(media.height, 360);
  assert.ok(media.fps >= 29 && media.fps <= 31);

  const out = path.join(tmp, 'reenc.mp4');
  const res = await convert.reencodeExport(src, out, '9:16', '1080', { durationSec: 2 });
  assert.equal(res.width, 1080);
  assert.equal(res.height, 1920);
  const media2 = await convert.probeMedia(out);
  assert.equal(media2.width, 1080);
  assert.equal(media2.height, 1920);
  assert.ok(fs.statSync(out).size > 1000);
});

test('checkTools: PATH 도구를 찾고 없는 도구는 구분한다', async () => {
  const binDir = path.join(tmp, 'test tools');
  fs.mkdirSync(binDir, { recursive: true });
  const stub = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const expected = path.join(binDir, stub);
  fs.writeFileSync(expected, '#!/bin/sh\necho fake\n', { mode: 0o755 });
  const key = process.platform === 'win32' ? 'Path' : 'PATH';
  const otherDir = path.join(tmp, 'missing');
  const status = await convert.checkTools({ ...Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'path')
  ), [key]: [otherDir, binDir].join(path.delimiter) + (process.platform === 'win32' ? '' : path.delimiter + '/usr/bin' + path.delimiter + '/bin') });
  assert.deepEqual(status.ffmpeg, { ok: true, path: expected });
  // Use a controlled PATH-only search on Windows, no machine-specific tools.
  if (process.platform === 'win32') assert.deepEqual(status['insta360-stitch'], { ok: false, path: null });
});
