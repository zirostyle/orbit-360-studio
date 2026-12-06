'use strict';
/**
 * project.js — 프로젝트 파일(.insta360proj) 형식
 *
 * 프로젝트는 JSON 파일 하나입니다. 영상 파일 자체를 복사하지 않고
 * 원본 경로와 편집 정보(타임라인, 키프레임, 각도 흐름, 설정)만 저장합니다.
 * 그래서 프로젝트를 다시 열 때 원본 파일이 제자리에 있어야 합니다.
 *
 * {
 *   "app": "orbit360-studio",   // v1 프로젝트("insta360-editor-mac")도 계속 열립니다
 *   "version": 1,
 *   "name": "리트릿 클럽 릴스",
 *   "createdAt": "2026-12-03T05:00:00.000Z",
 *   "updatedAt": "...",
 *   "settings": { "ratio": "9:16", "quality": "1080", "speed": 1 },
 *   "clips": [
 *     {
 *       "id": "clip-...",
 *       "kind": "360" | "flat",
 *       "name": "VID_20261129_..._00_254.insv",
 *       "sourcePath": "/Users/jiro/..." ,      // 원본 파일 (.insv / mp4 / mov)
 *       "stitchedPath": "/Users/.../변환된 영상/....mp4", // 360 클립의 스티칭 결과 (없으면 null)
 *       "trimIn": 0, "trimOut": 12.5,          // 초. trimOut이 0이면 끝까지
 *       "speed": 1,
 *       "transitionAfter": "none" | "fade" | "wipe" | "zoom",
 *       "keyframes": [ { "time": 0, "yaw": 0, "pitch": 0, "roll": 0, "fov": 75, "proj": 0 } ]
 *     }
 *   ],
 *   "flows": [
 *     { "id": "flow-...", "name": "달리기 따라가기",
 *       "points": [ { "t": 0, "yaw": 0, "pitch": 0, "fov": 75 } ] }  // t는 0~1 상대 시간
 *   ]
 * }
 */
const fs = require('node:fs');

const PROJECT_VERSION = 1;
/** 이 앱의 프로젝트 파일임을 나타내는 app 값. v1 값도 하위 호환으로 인정합니다. */
const APP_IDS = ['orbit360-studio', 'insta360-editor-mac'];
const TRANSITIONS = ['none', 'fade', 'wipe', 'zoom'];
const RATIOS = ['9:16', '16:9', '1:1', '4:5'];
const QUALITIES = ['1080', '4k'];

function newProject(name) {
  const now = new Date().toISOString();
  return {
    app: 'orbit360-studio',
    version: PROJECT_VERSION,
    name: name || '새 프로젝트',
    createdAt: now,
    updatedAt: now,
    settings: { ratio: '9:16', quality: '1080', speed: 1 },
    clips: [],
    flows: [],
  };
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function validateKeyframe(kf, where) {
  if (!kf || typeof kf !== 'object') throw new Error(`${where}: 키프레임이 올바르지 않습니다`);
  for (const k of ['time', 'yaw', 'pitch', 'roll', 'fov']) {
    if (!isFiniteNumber(kf[k])) throw new Error(`${where}: 키프레임 ${k} 값이 올바르지 않습니다`);
  }
  if (kf.proj !== undefined && ![0, 1, 2].includes(kf.proj)) throw new Error(`${where}: 보기 방식 값이 올바르지 않습니다`);
}

function validateClip(clip, i) {
  const where = `클립 ${i + 1}`;
  if (!clip || typeof clip !== 'object') throw new Error(`${where}: 형식이 올바르지 않습니다`);
  if (!['360', 'flat'].includes(clip.kind)) throw new Error(`${where}: 종류는 360 또는 flat이어야 합니다`);
  if (typeof clip.name !== 'string' || !clip.name) throw new Error(`${where}: 이름이 없습니다`);
  if (typeof clip.sourcePath !== 'string' || !clip.sourcePath) throw new Error(`${where}: 원본 파일 경로가 없습니다`);
  if (clip.trimIn !== undefined && !isFiniteNumber(clip.trimIn)) throw new Error(`${where}: 시작 시간이 올바르지 않습니다`);
  if (clip.trimOut !== undefined && !isFiniteNumber(clip.trimOut)) throw new Error(`${where}: 끝 시간이 올바르지 않습니다`);
  if (clip.transitionAfter !== undefined && !TRANSITIONS.includes(clip.transitionAfter)) {
    throw new Error(`${where}: 화면 전환 값이 올바르지 않습니다`);
  }
  if (Array.isArray(clip.keyframes)) clip.keyframes.forEach((kf, j) => validateKeyframe(kf, `${where} 키프레임 ${j + 1}`));
}

function validateProject(data) {
  if (!data || typeof data !== 'object') throw new Error('프로젝트 파일 형식이 올바르지 않습니다');
  if (!APP_IDS.includes(data.app)) throw new Error('이 앱의 프로젝트 파일이 아닙니다');
  if (data.version !== PROJECT_VERSION) throw new Error(`지원하지 않는 프로젝트 버전입니다 (v${data.version})`);
  if (!Array.isArray(data.clips)) throw new Error('클립 목록이 없습니다');
  if (data.settings) {
    if (data.settings.ratio && !RATIOS.includes(data.settings.ratio)) throw new Error('화면 비율 값이 올바르지 않습니다');
    if (data.settings.quality && !QUALITIES.includes(data.settings.quality)) throw new Error('화질 값이 올바르지 않습니다');
  }
  data.clips.forEach(validateClip);
  if (Array.isArray(data.flows)) {
    data.flows.forEach((flow, i) => {
      if (!flow || typeof flow.name !== 'string') throw new Error(`흐름 ${i + 1}: 이름이 없습니다`);
      if (!Array.isArray(flow.points)) throw new Error(`흐름 ${i + 1}: 경로 점이 없습니다`);
    });
  }
  return data;
}

/** 프로젝트를 JSON 문자열로 만듭니다 (저장 전 검증 포함). */
function serializeProject(project) {
  const copy = JSON.parse(JSON.stringify(project));
  copy.updatedAt = new Date().toISOString();
  copy.app = 'orbit360-studio';
  copy.version = PROJECT_VERSION;
  validateProject(copy);
  return JSON.stringify(copy, null, 2);
}

/** 프로젝트 파일 내용을 읽어 검증합니다. */
function parseProject(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`프로젝트 파일을 JSON으로 읽지 못했습니다: ${e.message}`);
  }
  return validateProject(data);
}

function saveProjectFile(filePath, project) {
  fs.writeFileSync(filePath, serializeProject(project), 'utf8');
  return filePath;
}

function loadProjectFile(filePath) {
  return parseProject(fs.readFileSync(filePath, 'utf8'));
}

/** 프로젝트에 없는 원본 파일이 있는지 확인합니다. [{clip, exists}] */
function checkClipFiles(project) {
  return (project.clips || []).map((clip) => ({
    clip,
    exists: Boolean(clip.sourcePath) && fs.existsSync(clip.sourcePath),
    stitchedExists: Boolean(clip.stitchedPath) && fs.existsSync(clip.stitchedPath),
  }));
}

module.exports = {
  PROJECT_VERSION,
  TRANSITIONS,
  RATIOS,
  QUALITIES,
  newProject,
  validateProject,
  serializeProject,
  parseProject,
  saveProjectFile,
  loadProjectFile,
  checkClipFiles,
};
