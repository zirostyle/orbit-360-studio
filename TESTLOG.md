# 테스트 기록 — Orbit 360 Studio (구 Insta360 편집기) Mac v1 / v1.1

작성: 2026-12-03. v1.1 항목 추가: 2026-12-06. 테스트 환경은 리눅스 VM (Node v24.22.1, npm 10.9.4, ffmpeg 8.1.2, Xvfb).
**맥 + 실제 X5 `.insv` 파일로는 아직 테스트하지 못했습니다. 퀘스트 실기기로도 아직 테스트하지 못했습니다.**

## v1.1 추가 테스트 (2026-12-06)

| 항목 | 방법 | 결과 |
|---|---|---|
| 단위 테스트 전체 | `npm test` (node --test, 3개 파일) | **26/26 통과** (기존 15개 + 프로젝트 호환 2개 + VR 서버 9개) |
| VR 서버: 뷰어 페이지 | 실제 HTTP GET `/` | **200**, A-Frame `a-videosphere`·`/video.mp4`·`Enter VR`·CDN 실패 안내 포함 확인 |
| VR 서버: 영상 전체 응답 | 실제 HTTP GET `/video.mp4` (실제 MP4 1.6MB) | **200**, `Content-Type: video/mp4`, `Accept-Ranges: bytes`, 전체 본문 일치 |
| VR 서버: Range 요청 | `bytes=0-1023` / `bytes=100-` / `bytes=-10` | **206** + 올바른 `Content-Range` + 부분 본문 일치 |
| VR 서버: 잘못된 Range·없는 경로 | `bytes=999999-` / `/nope` | **416** (`Content-Range: bytes */크기`), **404** |
| VR 서버: 포트 충돌 | 같은 포트로 2개 시작 | 두 번째 서버가 다음 포트(18085)로 자동 이동 |
| VR 서버: 중지 | stop() 후 요청 | `isRunning() false`, 연결 거부(ECONNREFUSED) |
| VR 서버: 없는 파일 | 존재하지 않는 경로로 시작 | 시작 거부 (에러) |
| VR 서버 라이브 검증 | ffmpeg으로 만든 실제 1920×960 MP4로 서버 시작 → curl 형태의 Node HTTP 요청 | 뷰어 200 / 영상 200 / Range 206 확인, LAN 주소 자동 감지됨 |
| 프로젝트 호환성 | v1 프로젝트(`app: insta360-editor-mac`) 검증 + 새 프로젝트 저장 시 `app: orbit360-studio` | **통과** — 구 프로젝트 계속 열림 |
| 헤드리스 스모크 테스트 | `xvfb-run electron . --no-sandbox --smoke-test` | **ok: true**, 콘솔 에러 0개. 제목이 "Orbit 360 Studio — Mac 데스크톱"으로 바뀐 것 확인. (stderr의 dbus/WebGL 경고는 VM 환경 소음이며 스모크 결과와 무관) |
| JS 문법 검사 | `npm run check` (신규 vr-server.js + test-vr-server.js 포함) | 통과 |

### v1.1에서 고친 것

- **이름 변경**: 제품명 "Insta360 편집기" → "Orbit 360 Studio" (package.json 앱 이름·appId·productName, 창 제목, UI 문구, README, PLAN.md). `.insv` 지원은 입력 경로 하나로 유지.
- **범용 360 MP4 바로 열기**: "360 MP4 열기" 버튼 + 메뉴 추가 — 변환 없이 360 클립으로 타임라인에 추가.
- **VR 스트리밍 서버 신규**: `src/vr-server.js` (순수 Node, Electron 무의존) + main.js IPC(`vr:start`/`vr:stop`/`vr:status`) + preload + 렌더러 "VR로 보기" 패널(QR 코드, LAN 주소, 사용법 안내). 앱 종료 시 서버 자동 중지.
- **의존성 추가**: `qrcode@^1.5.4` (QR 코드 생성, 동작 확인됨).
- **기타**: 변환 폴더·임시 폴더 이름을 새 앱 이름으로 변경, 프로젝트 저장 형식의 app 값을 `orbit360-studio`로 변경(구버전은 계속 읽힘), 흐름 저장 localStorage 키를 `orbit360-flows`로 변경(구 키도 읽어서 이관).

## 통과한 것

| 항목 | 방법 | 결과 |
|---|---|---|
| JS 문법 검사 | `npm run check` (main/preload/convert/project/app.js + 테스트 2개) | 통과 |
| 단위 테스트 15개 | `npm test` (node --test) | **15/15 통과** |
| 변환 명령 생성 | 가짜 `insta360-stitch` 바이너리로 `video <입력> <출력> --width 3840 --stabilization lock` 전달 확인, 진행률 42%→100% 수신 확인 | 통과 |
| 앞뒤 자르기 전달 | `--start 2 --end 8` 전달 확인 | 통과 |
| 변환 취소 | AbortController로 중단 → `cancelled` 에러 | 통과 |
| `info` 읽기 | 가짜 바이너리 JSON (duration 12.5, 5760×2880) 파싱 | 통과 |
| ffprobe + 재인코딩 (실제 ffmpeg) | 640×360 2초 테스트 영상 생성 → probe (길이·크기·fps) → 9:16 1080 재인코딩 → 출력 **1080×1920** 확인 | 통과 |
| 도구 확인 | PATH에 가짜 바이너리 3개 → 모두 ok | 통과 |
| 프로젝트 형식 | 검증(정상 통과 / app·버전·비율·화질·클립 종류·키프레임·전환 오류 거부), 직렬화·파싱 왕복, 파일 저장·불러오기, 깨진 JSON 거부, 파일 존재 확인 | 통과 |
| 목표 크기 계산 | 9:16/16:9/1:1/4:5 × 1080/4K 6종 (예: 9:16 1080 → 1080×1920) | 통과 — **개발 중 버그 1개 발견·수정**: 세로 비율에서 긴 변·짧은 변을 뒤집어 608×1080이 나오던 것을 고침 |
| 앱 실행 (헤드리스) | `xvfb-run electron . --no-sandbox --enable-unsafe-swiftshader --smoke-test` | **ok: true**, 콘솔 에러 0개. 창·제목·glcanvas·타임라인·1단계 활성화·`window.instaApp`·도구 상태 표시("설치가 필요해요" — 이 VM에 insta360-stitch가 없어서 정상) 모두 확인. WebGL은 SwiftShader 소프트웨어 렌더링으로 동작, 데모 파노라마 렌더 루프 실행됨 |
| 맥 패키징 | `electron-builder --mac --dir` (x64, arm64 각각) | **두 .app 모두 생성됨.** `dist/mac/Insta360 편집기.app` (x64), `dist/mac-arm64/Insta360 편집기.app` (arm64), 각 약 263MB. app.asar 안에 package.json + src 전체 포함 확인. 서명은 맥에서만 가능해서 건너뜀 (예상대로) |
| HTML/JS 참조 무결성 | app.js가 참조하는 id 72개 전부가 index.html에 존재하는지 검사 | 누락 없음. (검사 중 `exportBtn`/`stillBtn`/`exportNote`/`projectNameLabel` 누락을 발견해 수정함) |
| IPC 이름 일치 | preload ↔ main ↔ app.js 간 IPC 이름 대조 | 누락 3건 발견·수정: `writeTemp`, `onMenu`, `onConvertProgress` 추가; 프로젝트 저장/불러오기 이름 통일 (`saveProject`/`loadProject`/`openProject`/`checkProjectFiles`) |

## 개발 중 발견해 고친 버그

1. **targetSize 긴 변/짧은 변 뒤집힘** — 9:16 1080이 608×1080으로 계산되던 것을 1080×1920으로 수정 (`src/convert.js`).
2. **HTML에 없는 버튼 id 참조** — app.js가 `exportBtn`/`stillBtn`을 참조하는데 HTML에는 `recordBtn`/`snapBtn`만 있었음. 참조를 HTML에 맞춤. `exportNote`, `projectNameLabel` 요소 추가.
3. **preload ↔ app.js API 이름 불일치** — `saveProject`/`loadProject`/`openProject`/`checkProjectFiles`/`onMenu`/`onConvertProgress`/`writeTemp`를 preload에 추가.
4. **프로젝트 저장 형식 불일치** — 렌더러가 보내던 JSON에 `app` 필드·`settings`가 없어 검증이 실패하던 것을 project.js 형식에 맞춤. `project:save`가 문자열을 받으면 파싱하도록, `project:load`가 객체를 돌려주도록, `project:check-files`가 경로 배열을 받도록 main.js 수정.
5. **변환 진행률 요소 중복 생성** — 메인 프로세스의 작업 id와 렌더러의 표시 id가 달라 진행률 항목이 따로 생기던 것을 입력 경로 기준으로 연결하도록 수정.
6. **재인코딩 화질 대소문자** — `4K`와 `4k`가 달라 4K가 1080으로 처리되던 것을 소문자로 정규화.

## 아직 테스트하지 못한 것 (맥·퀘스트에서 필요)

- [ ] 퀘스트 실기기 VR 스트리밍 (QR 스캔 → Quest Browser → Enter VR → 헤드셋으로 360° 확인)
- [ ] 실제 X5 `.insv` 파일 변환 (insta360-stitch 실물 동작, 쌍 파일 처리, 8K 원본 속도)
- [ ] 맥에서 .app 더블클릭 실행 + Gatekeeper 우클릭 열기
- [ ] 맥에 ffmpeg + insta360-stitch 설치 후 "준비 완료" 표시
- [ ] 타임라인 내보내기 전체 흐름 (360 클립 + 폰 영상 + 전환 → MP4 저장 → 재생 확인)
- [ ] 프로젝트 저장 후 앱 재시작 → 불러오기
- [ ] 4K 내보내기 시간·용량
- [ ] 앱 아이콘 없음 (기본 Electron 아이콘) — 디자인 필요 시 별도

## 참고

- 스모크 테스트는 `--smoke-test --smoke-out=<경로>` 플래그로 실행 (`src/main.js`의 `runSmokeTest`).
  SwiftShader 성능 안내(GL Driver Message)는 앱 오류가 아니라서 결과에서 제외합니다.
- 테스트용 가짜 바이너리는 `tests/test-convert.js` 안에 있습니다. 실제 `.insv` 파일은 만들지 않았습니다.
