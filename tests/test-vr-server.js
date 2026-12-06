'use strict';
/**
 * test-vr-server.js — VR 스트리밍 서버(vr-server.js) 단위 테스트
 *
 * 검증 항목:
 *  - 서버 시작 / 뷰어 페이지 서빙 (A-Frame videosphere 포함)
 *  - 영상 파일 전체 응답 (200)
 *  - HTTP Range 요청 응답 (206, Content-Range, 부분 본문)
 *  - 잘못된 Range → 416
 *  - 없는 경로 → 404
 *  - 포트 충돌 시 다음 포트 시도
 *  - 서버 중지 후 응답 없음
 *  - 존재하지 않는 파일로 시작하면 에러
 *
 * 실제 HTTP 요청으로 검증합니다. Quest 실기기는 없습니다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const vr = require('../src/vr-server');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit360-vr-test-'));
// "가짜 MP4": 내용은 임의 바이트지만, Range 동작 검증에는 충분합니다.
const videoPath = path.join(tmp, 'sample-360.mp4');
const videoBytes = Buffer.from('FAKE-MP4-360-VIDEO-CONTENT-0123456789ABCDEFGHIJ'.repeat(20), 'utf8');
fs.writeFileSync(videoPath, videoBytes);

function request(port, reqPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: reqPath, method: 'GET', headers: headers || {} },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('startVrServer: 뷰어 페이지를 서빙한다 (A-Frame videosphere 포함)', async () => {
  const srv = await vr.startVrServer({ filePath: videoPath, port: 18080 });
  try {
    assert.equal(srv.isRunning(), true);
    assert.equal(srv.fileName, 'sample-360.mp4');
    const res = await request(srv.port, '/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    const html = res.body.toString('utf8');
    assert.ok(html.includes('a-videosphere'), 'a-videosphere가 있어야 한다');
    assert.ok(html.includes('/video.mp4'), '영상 경로가 있어야 한다');
    assert.ok(html.includes('aframe.io'), 'A-Frame CDN 스크립트가 있어야 한다');
    assert.ok(html.includes('Enter VR'), 'Enter VR 안내가 있어야 한다');
    assert.ok(html.includes('CDN'), 'CDN 실패 안내가 있어야 한다');
  } finally {
    await srv.stop();
  }
});

test('startVrServer: 영상 전체 요청은 200 + 전체 본문', async () => {
  const srv = await vr.startVrServer({ filePath: videoPath, port: 18081 });
  try {
    const res = await request(srv.port, '/video.mp4');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'video/mp4');
    assert.equal(res.headers['accept-ranges'], 'bytes');
    assert.equal(Number(res.headers['content-length']), videoBytes.length);
    assert.deepEqual(res.body, videoBytes);
  } finally {
    await srv.stop();
  }
});

test('startVrServer: Range 요청은 206 + Content-Range + 부분 본문', async () => {
  const srv = await vr.startVrServer({ filePath: videoPath, port: 18082 });
  try {
    const res = await request(srv.port, '/video.mp4', { Range: 'bytes=0-99' });
    assert.equal(res.status, 206);
    assert.equal(res.headers['content-range'], 'bytes 0-99/' + videoBytes.length);
    assert.equal(Number(res.headers['content-length']), 100);
    assert.deepEqual(res.body, videoBytes.subarray(0, 100));

    const open = await request(srv.port, '/video.mp4', { Range: 'bytes=100-' });
    assert.equal(open.status, 206);
    assert.equal(open.headers['content-range'], 'bytes 100-' + (videoBytes.length - 1) + '/' + videoBytes.length);
    assert.deepEqual(open.body, videoBytes.subarray(100));

    const suffix = await request(srv.port, '/video.mp4', { Range: 'bytes=-10' });
    assert.equal(suffix.status, 206);
    assert.deepEqual(suffix.body, videoBytes.subarray(videoBytes.length - 10));
  } finally {
    await srv.stop();
  }
});

test('startVrServer: 잘못된 Range는 416, 없는 경로는 404', async () => {
  const srv = await vr.startVrServer({ filePath: videoPath, port: 18083 });
  try {
    const bad = await request(srv.port, '/video.mp4', { Range: 'bytes=999999-' });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers['content-range'], 'bytes */' + videoBytes.length);

    const nf = await request(srv.port, '/nope');
    assert.equal(nf.status, 404);
  } finally {
    await srv.stop();
  }
});

test('startVrServer: 포트 충돌 시 다음 포트를 쓴다', async () => {
  const first = await vr.startVrServer({ filePath: videoPath, port: 18084 });
  try {
    const second = await vr.startVrServer({ filePath: videoPath, port: 18084 });
    try {
      assert.equal(second.port, 18085);
      assert.notEqual(second.port, first.port);
      const res = await request(second.port, '/');
      assert.equal(res.status, 200);
    } finally {
      await second.stop();
    }
  } finally {
    await first.stop();
  }
});

test('startVrServer: 중지하면 더 이상 응답하지 않는다', async () => {
  const srv = await vr.startVrServer({ filePath: videoPath, port: 18086 });
  const port = srv.port;
  await srv.stop();
  assert.equal(srv.isRunning(), false);
  await assert.rejects(request(port, '/'), /ECONNREFUSED/);
});

test('startVrServer: 없는 파일이면 시작하지 않는다', async () => {
  await assert.rejects(
    vr.startVrServer({ filePath: path.join(tmp, 'no-such-file.mp4'), port: 18087 }),
    /찾을 수 없어요/,
  );
});

test('getLanIp: 문자열 또는 null을 돌려준다', () => {
  const ip = vr.getLanIp();
  assert.ok(ip === null || (/^\d+\.\d+\.\d+\.\d+$/.test(ip) && !ip.startsWith('127.')));
});

test('parseRange: 경계 조건', () => {
  assert.deepEqual(vr.parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(vr.parseRange('bytes=50-', 100), { start: 50, end: 99 });
  assert.deepEqual(vr.parseRange('bytes=-5', 100), { start: 95, end: 99 });
  assert.equal(vr.parseRange('bytes=100-', 100), null);
  assert.equal(vr.parseRange('bytes=90-10', 100), null);
  assert.equal(vr.parseRange('items=0-9', 100), null);
  assert.equal(vr.parseRange(undefined, 100), null);
});
