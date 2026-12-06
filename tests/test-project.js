'use strict';
/**
 * tests/test-project.js — project.js 단위 테스트
 * .insta360proj 형식 검증·저장·불러오기·파일 존재 확인을 검증합니다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const project = require('../src/project');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'insta360-proj-test-'));

function sampleProject() {
  return {
    app: 'insta360-editor-mac',
    version: 1,
    name: '테스트 프로젝트',
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    settings: { ratio: '9:16', quality: '1080', speed: 1 },
    clips: [
      {
        id: 'clip-1', kind: '360', name: 'VID_0001.insv',
        sourcePath: '/tmp/VID_0001.insv', stitchedPath: '/tmp/VID_0001_stitched.mp4',
        trimIn: 0, trimOut: 12.5, speed: 1, transitionAfter: 'fade',
        keyframes: [{ time: 0, yaw: 0, pitch: 0, roll: 0, fov: 75, proj: 0 }],
        duration: 30,
      },
      {
        id: 'clip-2', kind: 'flat', name: 'phone.mp4',
        sourcePath: '/tmp/phone.mp4', stitchedPath: null,
        trimIn: 1, trimOut: 0, speed: 1, transitionAfter: 'none',
        keyframes: [], duration: 8,
      },
    ],
    flows: [
      { id: 'flow-1', name: '달리기 따라가기', points: [{ t: 0, yaw: -30, pitch: 0, fov: 75 }, { t: 1, yaw: 30, pitch: 0, fov: 75 }] },
    ],
  };
}

test('validateProject: 올바른 프로젝트는 통과한다', () => {
  const validated = project.validateProject(sampleProject());
  assert.equal(validated.name, '테스트 프로젝트');
  assert.equal(validated.clips.length, 2);
});

test('validateProject: app/버전/비율/화질이 틀리면 거부한다', () => {
  const badApp = sampleProject(); badApp.app = 'other';
  assert.throws(() => project.validateProject(badApp), /이 앱의 프로젝트/);
  const badVer = sampleProject(); badVer.version = 99;
  assert.throws(() => project.validateProject(badVer), /지원하지 않는 프로젝트 버전/);
  const badRatio = sampleProject(); badRatio.settings.ratio = '2:1';
  assert.throws(() => project.validateProject(badRatio), /화면 비율/);
  const badQuality = sampleProject(); badQuality.settings.quality = '720';
  assert.throws(() => project.validateProject(badQuality), /화질/);
  const badClip = sampleProject(); badClip.clips[0].kind = 'panorama';
  assert.throws(() => project.validateProject(badClip), /종류는 360 또는 flat/);
  const badKf = sampleProject(); badKf.clips[0].keyframes[0].yaw = '왼쪽';
  assert.throws(() => project.validateProject(badKf), /키프레임/);
  const badTrans = sampleProject(); badTrans.clips[0].transitionAfter = 'spin';
  assert.throws(() => project.validateProject(badTrans), /화면 전환/);
});

test('serialize/parse: 저장하고 읽으면 내용이 그대로 돌아온다', () => {
  const src = sampleProject();
  const text = project.serializeProject(src);
  const back = project.parseProject(text);
  assert.equal(back.name, '테스트 프로젝트');
  assert.equal(back.clips.length, 2);
  assert.equal(back.clips[0].transitionAfter, 'fade');
  assert.equal(back.clips[0].keyframes[0].fov, 75);
  assert.equal(back.flows[0].points.length, 2);
  assert.equal(back.settings.ratio, '9:16');
});

test('save/load: 파일로 저장하고 다시 읽는다', () => {
  const file = path.join(tmp, 'test.insta360proj');
  project.saveProjectFile(file, sampleProject());
  assert.ok(fs.existsSync(file));
  const loaded = project.loadProjectFile(file);
  assert.equal(loaded.name, '테스트 프로젝트');
  assert.equal(loaded.clips[1].kind, 'flat');
});

test('parseProject: 깨진 JSON은 에러', () => {
  assert.throws(() => project.parseProject('{ 깨진'), /JSON으로 읽지 못했습니다/);
});

test('checkClipFiles: 있는 파일과 없는 파일을 구분한다', () => {
  const real = path.join(tmp, 'real.mp4');
  fs.writeFileSync(real, 'x');
  const proj = sampleProject();
  proj.clips[0].sourcePath = real;
  proj.clips[0].stitchedPath = path.join(tmp, '없음.mp4');
  const res = project.checkClipFiles(proj);
  assert.equal(res[0].exists, true);
  assert.equal(res[0].stitchedExists, false);
  assert.equal(res[1].exists, false);
});

test('validateProject: v1 프로젝트(구 app 값)도 계속 열린다', () => {
  const old = sampleProject(); // app: 'insta360-editor-mac' (v1)
  assert.equal(project.validateProject(old).app, 'insta360-editor-mac');
  const current = sampleProject(); current.app = 'orbit360-studio';
  assert.equal(project.validateProject(current).app, 'orbit360-studio');
});

test('newProject/serialize: 새 프로젝트는 orbit360-studio로 저장된다', () => {
  const p = project.newProject('새 릴스');
  assert.equal(p.app, 'orbit360-studio');
  const text = project.serializeProject(sampleProject());
  assert.equal(JSON.parse(text).app, 'orbit360-studio');
});

test('newProject: 기본값', () => {
  const p = project.newProject('새 릴스');
  assert.equal(p.name, '새 릴스');
  assert.equal(p.version, 1);
  assert.equal(p.settings.ratio, '9:16');
  assert.deepEqual(p.clips, []);
});
