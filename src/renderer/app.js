'use strict';
/* =====================================================================
 * Orbit 360 Studio — Mac 데스크톱 v1.1
 * 기반: 웹 앱(360 리프레임 편집기)의 편집 화면 + 데스크톱 확장
 *  - 범용 360 MP4 바로 열기 (GoPro Max, Ricoh Theta 등 equirectangular 360 영상)
 *  - .insv 원본 열기 (Insta360 — 메인 프로세스가 insta360-stitch로 변환)
 *  - 캡컷식 타임라인 (360 클립 + 폰 영상, 화면 전환)
 *  - 각도 흐름 저장/재사용, 프로젝트 저장/불러오기
 *  - 앞뒤 자르기, 여러 파일 한 번에 변환, 화질 1080/4K, 비율 4종
 *  - VR로 보기: 내장 로컬 서버로 Meta Quest에서 360 영상을 헤드셋으로 확인
 * ===================================================================== */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var IS_DESKTOP = Boolean(window.instaApp && window.instaApp.isDesktop);
  var api = window.instaApp || null;

  /* ---------- 상태 ---------- */
  var state = {
    yaw: 0, pitch: 0, roll: 0, fov: 75,
    proj: 0,
    ratio: '9:16',
    quality: '1080',
    sourceType: 'demo', // demo | image | video(360) | flat(폰 영상)
    duration: 30,
    demoTime: 0,
    playing: false,
    keyframes: [],
    followKf: true,
    smooth: true,
    recording: false,
    // 데스크톱 확장
    clips: [],          // {id, kind:'360'|'flat', name, sourcePath, stitchedPath, trimIn, trimOut, speed, transitionAfter, keyframes, duration}
    activeClipId: null,
    flows: [],          // {id, name, points:[{t,yaw,pitch,fov}]} t는 0~1 상대 시간
    flowPoints: [],     // 현재 드래그로 기록 중인 흐름 점들
    projectName: '새 프로젝트',
    projectPath: null,
    tools: null,
  };

  function uid(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 10000);
  }
  function fileUrl(p) {
    // 로컬 경로 → file:// URL (공백·한글 포함 경로 대응)
    return 'file://' + String(p).split('/').map(function (seg) { return encodeURIComponent(seg); }).join('/');
  }
  function toUrl(p) {
    // 이미 file:// 또는 blob: URL이면 그대로, 로컬 경로면 file://로 변환
    var s = String(p || '');
    if (s.indexOf('file://') === 0 || s.indexOf('blob:') === 0 || s.indexOf('data:') === 0) return s;
    return fileUrl(s);
  }
  function baseName(p) {
    return String(p).split('/').pop();
  }
  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  /* ---------- 데모 파노라마 (절차적 등거리 파노라마) ---------- */
  function makeDemoPanorama() {
    var W = 2048, H = 1024;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d');
    var sky = x.createLinearGradient(0, 0, 0, H * 0.52);
    sky.addColorStop(0, '#2e6fb7'); sky.addColorStop(0.7, '#8fc3e8'); sky.addColorStop(1, '#dceefb');
    x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.52);
    x.fillStyle = '#fff3b0'; x.beginPath(); x.arc(W * 0.62, H * 0.16, 34, 0, 7); x.fill();
    x.fillStyle = 'rgba(255,243,176,.35)'; x.beginPath(); x.arc(W * 0.62, H * 0.16, 62, 0, 7); x.fill();
    x.fillStyle = 'rgba(255,255,255,.85)';
    [[0.15, 0.14, 70], [0.2, 0.12, 48], [0.83, 0.2, 60], [0.88, 0.18, 40], [0.4, 0.09, 52]].forEach(function (cl) {
      x.beginPath(); x.ellipse(W * cl[0], H * cl[1], cl[2], cl[2] * 0.36, 0, 0, 7); x.fill();
    });
    x.fillStyle = '#5b7d68';
    x.beginPath(); x.moveTo(0, H * 0.52);
    for (var i = 0; i <= 16; i++) { x.lineTo(W * i / 16, H * (0.52 - (0.10 + 0.07 * Math.abs(Math.sin(i * 1.7))))); }
    x.lineTo(W, H * 0.52); x.closePath(); x.fill();
    x.fillStyle = '#476350';
    x.beginPath(); x.moveTo(0, H * 0.52);
    for (var j = 0; j <= 16; j++) { x.lineTo(W * j / 16, H * (0.52 - (0.05 + 0.05 * Math.abs(Math.cos(j * 2.1))))); }
    x.lineTo(W, H * 0.52); x.closePath(); x.fill();
    var gnd = x.createLinearGradient(0, H * 0.52, 0, H);
    gnd.addColorStop(0, '#7fae6d'); gnd.addColorStop(1, '#4d7a42');
    x.fillStyle = gnd; x.fillRect(0, H * 0.52, W, H * 0.48);
    x.fillStyle = '#c9b18a';
    x.beginPath();
    x.moveTo(W * 0.47, H); x.lineTo(W * 0.5, H * 0.54); x.lineTo(W * 0.53, H * 0.54); x.lineTo(W * 0.58, H); x.closePath(); x.fill();
    function tree(tx, s) {
      x.fillStyle = '#5a4632'; x.fillRect(tx - 4 * s, H * 0.52 - 46 * s, 8 * s, 46 * s);
      x.fillStyle = '#2f6b3a'; x.beginPath(); x.arc(tx, H * 0.52 - 70 * s, 30 * s, 0, 7); x.fill();
    }
    tree(W * 0.08, 1); tree(W * 0.3, 0.8); tree(W * 0.68, 1.1); tree(W * 0.92, 0.9); tree(W * 0.44, 0.65);
    x.fillStyle = '#e5484d'; x.beginPath(); x.arc(W * 0.5, H * 0.47, 15, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = 'bold 20px sans-serif'; x.textAlign = 'center';
    x.fillText('러너', W * 0.5, H * 0.47 + 7);
    x.font = '900 44px sans-serif'; x.textAlign = 'center';
    function label(u, txt, col) {
      x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(u * W - 118, H * 0.30 - 38, 236, 62);
      x.fillStyle = col; x.fillText(txt, u * W, H * 0.30 + 8);
    }
    label(0.5, '정면 FRONT', '#ffffff');
    label(0.75, '오른쪽 90°', '#ffe08a');
    label(0.25, '왼쪽 −90°', '#ffe08a');
    label(0.02, '뒤 180°', '#ffb3b5'); label(0.98, '뒤 180°', '#ffb3b5');
    x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 2;
    for (var k = 0; k < 8; k++) { x.beginPath(); x.moveTo(W * k / 8, 0); x.lineTo(W * k / 8, H); x.stroke(); }
    x.font = '600 22px sans-serif'; x.fillStyle = 'rgba(255,255,255,.9)';
    x.fillText('샘플 파노라마 — 실제 영상을 불러오면 이 화면이 내 영상으로 바뀌어요', W * 0.5, H * 0.93);
    return c;
  }

  /* ---------- WebGL (360 뷰어) ---------- */
  var canvas = $('glcanvas'), stage = $('stage');
  var gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: true });
  var tex = null, prog = null, uLoc = {};
  var demoCanvas = makeDemoPanorama();
  var imgEl = null;

  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); }
    return s;
  }
  function initGL() {
    if (!gl) { console.info('WebGL을 사용할 수 없어 360 미리보기가 꺼집니다.'); return; }
    var vs = 'attribute vec2 a_pos; varying vec2 v_uv; void main(){ v_uv = a_pos*0.5+0.5; gl_Position = vec4(a_pos,0.0,1.0); }';
    var fs = [
      'precision highp float;',
      'varying vec2 v_uv;',
      'uniform sampler2D u_tex;',
      'uniform float u_yaw, u_pitch, u_roll, u_fov, u_aspect;',
      'uniform int u_proj;',
      'const float PI = 3.14159265359;',
      'mat3 rotY(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }',
      'mat3 rotX(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }',
      'void main(){',
      '  vec2 ndc = v_uv*2.0-1.0;',
      '  float cr = cos(u_roll), sr = sin(u_roll);',
      '  ndc = mat2(cr,-sr,sr,cr)*ndc;',
      '  vec3 dir;',
      '  if(u_proj==1){',
      '    vec2 p = ndc*vec2(u_aspect,1.0)*1.35;',
      '    float r2 = dot(p,p);',
      '    dir = normalize(vec3(2.0*p.x, 1.0-r2, 2.0*p.y));',
      '  } else if(u_proj==2){',
      '    vec2 p = ndc*vec2(u_aspect,1.0);',
      '    float r = clamp(length(p),0.0,1.6);',
      '    float theta = r*u_fov*0.5;',
      '    float phi = atan(p.y,p.x);',
      '    dir = vec3(sin(theta)*cos(phi), sin(theta)*sin(phi), -cos(theta));',
      '    if(length(p)>1.45){ gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }',
      '  } else {',
      '    float t = tan(u_fov*0.5);',
      '    dir = normalize(vec3(ndc.x*u_aspect*t, ndc.y*t, -1.0));',
      '  }',
      '  dir = rotY(u_yaw)*rotX(u_pitch)*dir;',
      '  float lon = atan(dir.x, -dir.z);',
      '  float lat = asin(clamp(dir.y,-1.0,1.0));',
      '  vec2 euv = vec2(lon/(2.0*PI)+0.5, lat/PI+0.5);',
      '  gl_FragColor = texture2D(u_tex, euv);',
      '}'
    ].join('\n');
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog); gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ['u_tex', 'u_yaw', 'u_pitch', 'u_roll', 'u_fov', 'u_aspect', 'u_proj'].forEach(function (n) { uLoc[n] = gl.getUniformLocation(prog, n); });
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    uploadTexture(demoCanvas);
  }
  function uploadTexture(src) {
    if (!gl || !src) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch (e) { /* 이미지가 아직 준비 안 됨 */ }
  }
  var video = $('srcVideo');
  var flatVideo = $('flatVideo');
  function render() {
    if (!gl) return;
    if (state.sourceType === 'video' && video.readyState >= 2) { uploadTexture(video); }
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(stage.clientWidth * dpr), h = Math.round(stage.clientHeight * dpr);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1i(uLoc.u_tex, 0);
    gl.uniform1f(uLoc.u_yaw, state.yaw * Math.PI / 180);
    gl.uniform1f(uLoc.u_pitch, state.pitch * Math.PI / 180);
    gl.uniform1f(uLoc.u_roll, state.roll * Math.PI / 180);
    gl.uniform1f(uLoc.u_fov, state.fov * Math.PI / 180);
    gl.uniform1f(uLoc.u_aspect, canvas.width / Math.max(1, canvas.height));
    gl.uniform1i(uLoc.u_proj, state.proj);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /* ---------- 화면 비율 ---------- */
  function applyRatio() {
    var parts = state.ratio.split(':'); var rw = +parts[0], rh = +parts[1];
    var outer = stage.parentElement;
    var availW = outer.clientWidth, availH = Math.max(320, Math.min(window.innerHeight * 0.68, 640));
    var w = availW, h = w * rh / rw;
    if (h > availH) { h = availH; w = h * rw / rh; }
    stage.style.width = w + 'px'; stage.style.height = h + 'px';
  }
  function setStep(n) {
    document.querySelectorAll('#stepsBar li').forEach(function (li) {
      var s = +li.getAttribute('data-step');
      li.classList.toggle('active', s === n);
      li.classList.toggle('done', s < n);
    });
  }

  /* ---------- 시간 / 재생 ---------- */
  function activeClip() {
    return state.clips.find(function (c) { return c.id === state.activeClipId; }) || null;
  }
  function clipRange(clip) {
    var d = clip ? (clip.duration || curDuration()) : curDuration();
    var start = clip ? (clip.trimIn || 0) : 0;
    var end = clip && clip.trimOut > 0 ? Math.min(clip.trimOut, d) : d;
    return { start: start, end: Math.max(start, end), duration: d };
  }
  function curTime() {
    if (state.sourceType === 'video') return video.currentTime || 0;
    if (state.sourceType === 'flat') return flatVideo.currentTime || 0;
    return state.demoTime;
  }
  function curDuration() {
    if (state.sourceType === 'video') return (video.duration && isFinite(video.duration)) ? video.duration : 0;
    if (state.sourceType === 'flat') return (flatVideo.duration && isFinite(flatVideo.duration)) ? flatVideo.duration : 0;
    if (state.sourceType === 'image') return 10;
    return state.duration;
  }
  function seekTo(t) {
    var clip = activeClip();
    var range = clipRange(clip);
    t = Math.max(range.start, Math.min(range.end, t));
    if (state.sourceType === 'video') { video.currentTime = t; }
    else if (state.sourceType === 'flat') { flatVideo.currentTime = t; }
    else { state.demoTime = t; }
    applyKeyframesAt(t);
    updateTimeUI();
  }
  function fmt(t) {
    t = Math.max(0, Math.floor(t || 0));
    return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2);
  }
  function setPlaying(p) {
    state.playing = p;
    $('playBtn').textContent = p ? '❚❚' : '▶';
    var el = state.sourceType === 'flat' ? flatVideo : video;
    if (state.sourceType === 'video' || state.sourceType === 'flat') {
      if (p) { el.play().catch(function () {}); } else { el.pause(); }
    }
  }
  $('playBtn').addEventListener('click', function () { setPlaying(!state.playing); });
  $('speedSel').addEventListener('change', function () {
    video.playbackRate = parseFloat(this.value);
    flatVideo.playbackRate = parseFloat(this.value);
  });
  $('seek').addEventListener('input', function () {
    var clip = activeClip();
    var range = clipRange(clip);
    seekTo(range.start + (range.end - range.start) * this.value / 1000);
  });
  video.addEventListener('loadedmetadata', function () {
    video.playbackRate = parseFloat($('speedSel').value);
    updateTimeUI();
  });
  flatVideo.addEventListener('loadedmetadata', function () {
    flatVideo.playbackRate = parseFloat($('speedSel').value);
    updateTimeUI();
  });
  video.addEventListener('ended', function () { setPlaying(false); });
  flatVideo.addEventListener('ended', function () { setPlaying(false); });

  function updateTimeUI() {
    var clip = activeClip();
    var range = clipRange(clip);
    var t = curTime(), d = range.end;
    $('timeLabel').textContent = fmt(t) + ' / ' + fmt(d);
    if (document.activeElement !== $('seek')) {
      $('seek').value = (range.end > range.start) ? Math.round((t - range.start) / (range.end - range.start) * 1000) : 0;
    }
    var pct = d > 0 ? (t / d * 100) : 0;
    $('kfFill').style.width = pct + '%';
    $('kfPlayhead').style.left = pct + '%';
  }

  /* ---------- 키프레임 ---------- */
  function angLerp(a, b, t) {
    var d = ((b - a + 540) % 360) - 180;
    return a + d * t;
  }
  function applyKeyframesAt(t) {
    if (!state.followKf || state.keyframes.length === 0) return;
    var kfs = state.keyframes;
    var k = null;
    if (t <= kfs[0].time) { k = kfs[0]; setAngles(k, false); return; }
    if (t >= kfs[kfs.length - 1].time) { k = kfs[kfs.length - 1]; setAngles(k, false); return; }
    for (var i = 0; i < kfs.length - 1; i++) {
      var a = kfs[i], b = kfs[i + 1];
      if (t >= a.time && t <= b.time) {
        var u = (t - a.time) / Math.max(0.001, b.time - a.time);
        if (state.smooth) u = u * u * (3 - 2 * u);
        setAngles({
          yaw: angLerp(a.yaw, b.yaw, u),
          pitch: a.pitch + (b.pitch - a.pitch) * u,
          roll: a.roll + (b.roll - a.roll) * u,
          fov: a.fov + (b.fov - a.fov) * u,
          proj: u < 0.5 ? a.proj : b.proj
        }, false);
        return;
      }
    }
  }
  function setAngles(a, fromUser) {
    if (a.yaw !== undefined) state.yaw = ((a.yaw + 540) % 360) - 180;
    if (a.pitch !== undefined) state.pitch = Math.max(-90, Math.min(90, a.pitch));
    if (a.roll !== undefined) state.roll = Math.max(-45, Math.min(45, a.roll));
    if (a.fov !== undefined) state.fov = Math.max(20, Math.min(140, a.fov));
    if (a.proj !== undefined && a.proj !== state.proj) { state.proj = a.proj; syncProjSeg(); }
    syncAngleUI();
    if (fromUser) saveClipKeyframes();
  }
  function sortKfs() { state.keyframes.sort(function (a, b) { return a.time - b.time; }); }
  function addKeyframe(time, angles) {
    var t = Math.round(time * 10) / 10;
    var existing = -1;
    for (var i = 0; i < state.keyframes.length; i++) { if (Math.abs(state.keyframes[i].time - t) < 0.15) existing = i; }
    var kf = { time: t, yaw: angles.yaw, pitch: angles.pitch, roll: angles.roll, fov: angles.fov, proj: angles.proj };
    if (existing >= 0) state.keyframes[existing] = kf; else state.keyframes.push(kf);
    sortKfs(); renderKfUI(); saveClipKeyframes();
  }
  function saveClipKeyframes() {
    var clip = activeClip();
    if (clip) clip.keyframes = state.keyframes.map(function (k) { return { time: k.time, yaw: k.yaw, pitch: k.pitch, roll: k.roll, fov: k.fov, proj: k.proj }; });
  }
  $('addKfBtn').addEventListener('click', function () {
    addKeyframe(curTime(), state);
    toast('키프레임을 추가했어요 — ' + fmt(curTime()) + ' · Yaw ' + Math.round(state.yaw) + '°');
  });
  $('resetAngleBtn').addEventListener('click', function () {
    setAngles({ yaw: 0, pitch: 0, roll: 0, fov: 75 });
    toast('각도를 초기화했어요');
  });
  $('panBtn').addEventListener('click', function () {
    var t = curTime(), d = curDuration();
    if (d > 0 && t + 3 > d) { toast('영상 끝부분이라 3초 팬을 만들 수 없어요. 조금 앞에서 시도해 주세요'); return; }
    addKeyframe(t, state);
    addKeyframe(t + 3, { yaw: state.yaw + 60, pitch: state.pitch, roll: state.roll, fov: state.fov, proj: state.proj });
    toast('3초 자동 팬을 만들었어요. 재생해서 확인해 보세요');
  });
  $('zoominBtn').addEventListener('click', function () {
    var t = curTime(), d = curDuration();
    if (d > 0 && t + 3 > d) { toast('영상 끝부분이라 3초 줌인을 만들 수 없어요. 조금 앞에서 시도해 주세요'); return; }
    addKeyframe(t, state);
    addKeyframe(t + 3, { yaw: state.yaw, pitch: state.pitch, roll: state.roll, fov: Math.max(32, state.fov - 35), proj: state.proj });
    toast('3초 자동 줌인을 만들었어요. 재생해서 확인해 보세요');
  });
  function renderKfUI() {
    var track = $('kfTrack');
    track.querySelectorAll('.kf-marker').forEach(function (m) { m.remove(); });
    var d = curDuration();
    state.keyframes.forEach(function (kf, idx) {
      var b = document.createElement('button');
      b.className = 'kf-marker'; b.type = 'button';
      b.style.left = (d > 0 ? (kf.time / d * 100) : 0) + '%';
      b.setAttribute('aria-label', fmt(kf.time) + ' 키프레임으로 이동');
      b.addEventListener('click', function (e) { e.stopPropagation(); seekTo(kf.time); setAngles(kf); });
      track.appendChild(b);
      void idx;
    });
    $('kfCountLabel').textContent = '키프레임 ' + state.keyframes.length + '개';
    var wrap = $('kfListWrap');
    if (state.keyframes.length === 0) {
      wrap.innerHTML = '<div class="empty-note">아직 키프레임이 없어요. 각도를 잡고 위쪽 노란 버튼을 누르면 여기에 쌓여요.</div>';
      return;
    }
    wrap.innerHTML = '';
    var list = document.createElement('div'); list.className = 'kf-list';
    state.keyframes.forEach(function (kf, idx) {
      var item = document.createElement('div'); item.className = 'kf-item';
      item.innerHTML = '<span class="diamond"></span><div class="info"><b class="mono">' + fmt(kf.time) + '</b><span>Yaw ' + Math.round(kf.yaw) + '° · Pitch ' + Math.round(kf.pitch) + '° · FOV ' + Math.round(kf.fov) + '°</span></div>';
      var go = document.createElement('button'); go.textContent = '이동';
      go.addEventListener('click', function () { seekTo(kf.time); setAngles(kf); });
      var del = document.createElement('button'); del.textContent = '삭제'; del.className = 'del';
      del.addEventListener('click', function () { state.keyframes.splice(idx, 1); renderKfUI(); saveClipKeyframes(); toast('키프레임을 삭제했어요'); });
      item.appendChild(go); item.appendChild(del);
      list.appendChild(item);
    });
    wrap.appendChild(list);
  }
  $('kfTrack').addEventListener('click', function (e) {
    var r = this.getBoundingClientRect();
    var clip = activeClip();
    var range = clipRange(clip);
    seekTo(range.start + (range.end - range.start) * (e.clientX - r.left) / r.width);
  });
  $('followKf').addEventListener('click', function () {
    state.followKf = !state.followKf;
    this.setAttribute('aria-checked', state.followKf ? 'true' : 'false');
  });
  $('smoothKf').addEventListener('click', function () {
    state.smooth = !state.smooth;
    this.setAttribute('aria-checked', state.smooth ? 'true' : 'false');
  });

  /* ---------- 각도 조절 ---------- */
  function syncAngleUI() {
    $('yawRange').value = state.yaw; $('pitchRange').value = state.pitch;
    $('fovRange').value = state.fov; $('rollRange').value = state.roll;
    $('yawOut').textContent = Math.round(state.yaw) + '°';
    $('pitchOut').textContent = Math.round(state.pitch) + '°';
    $('fovOut').textContent = Math.round(state.fov) + '°';
    $('rollOut').textContent = Math.round(state.roll) + '°';
    $('chipYaw').textContent = 'YAW ' + Math.round(state.yaw) + '°';
    $('chipPitch').textContent = 'PITCH ' + Math.round(state.pitch) + '°';
    $('chipFov').textContent = 'FOV ' + Math.round(state.fov) + '°';
  }
  [['yawRange', 'yaw'], ['pitchRange', 'pitch'], ['fovRange', 'fov'], ['rollRange', 'roll']].forEach(function (pair) {
    $(pair[0]).addEventListener('input', function () {
      var o = {}; o[pair[1]] = parseFloat(this.value); setAngles(o, true);
    });
  });
  document.querySelectorAll('[data-view]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var v = this.getAttribute('data-view');
      if (v === 'front') setAngles({ yaw: 0, pitch: 0 }, true);
      if (v === 'left') setAngles({ yaw: -90, pitch: 0 }, true);
      if (v === 'right') setAngles({ yaw: 90, pitch: 0 }, true);
      if (v === 'back') setAngles({ yaw: 180, pitch: 0 }, true);
      if (v === 'up') setAngles({ pitch: 55 }, true);
      if (v === 'down') setAngles({ pitch: -55 }, true);
      if (v === 'level') setAngles({ pitch: 0, roll: 0 }, true);
    });
  });

  /* ---------- 드래그로 각도 잡기 + 흐름 기록 ---------- */
  var drag = null;
  var lastFlowRecord = 0;
  function recordFlowPoint() {
    var now = performance.now();
    if (now - lastFlowRecord < 90) return;
    lastFlowRecord = now;
    var clip = activeClip();
    var range = clipRange(clip);
    var t = range.end > range.start ? (curTime() - range.start) / (range.end - range.start) : 0;
    state.flowPoints.push({ t: Math.max(0, Math.min(1, t)), yaw: state.yaw, pitch: state.pitch, fov: state.fov });
    if (state.flowPoints.length > 400) state.flowPoints.shift();
    drawFlow();
  }
  stage.addEventListener('pointerdown', function (e) {
    drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch, pointers: {} };
    drag.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    stage.setPointerCapture(e.pointerId);
    recordFlowPoint();
  });
  stage.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (drag.pointers[e.pointerId] !== undefined) drag.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    var pts = Object.values(drag.pointers);
    if (pts.length === 2 && drag.pinchDist) {
      var nd = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      setAngles({ fov: drag.pinchFov * drag.pinchDist / Math.max(20, nd) }, true);
      return;
    }
    if (pts.length === 2) { drag.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y); drag.pinchFov = state.fov; return; }
    var scale = state.fov / Math.max(200, stage.clientHeight);
    setAngles({ yaw: drag.yaw - (e.clientX - drag.x) * scale, pitch: drag.pitch + (e.clientY - drag.y) * scale }, true);
    recordFlowPoint();
  });
  function endDrag(e) {
    if (drag && drag.pointers) delete drag.pointers[e.pointerId];
    if (!drag || Object.keys(drag.pointers).length === 0) { drag = null; }
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    setAngles({ fov: state.fov + (e.deltaY > 0 ? 4 : -4) }, true);
  }, { passive: false });

  /* ---------- 비율 · 보기 방식 ---------- */
  $('ratioSeg').querySelectorAll('button').forEach(function (b) {
    b.addEventListener('click', function () {
      $('ratioSeg').querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active'); state.ratio = b.getAttribute('data-ratio'); applyRatio();
    });
  });
  function syncProjSeg() {
    $('projSeg').querySelectorAll('button').forEach(function (x) {
      x.classList.toggle('active', +x.getAttribute('data-proj') === state.proj);
    });
  }
  $('projSeg').querySelectorAll('button').forEach(function (b) {
    b.addEventListener('click', function () { state.proj = +b.getAttribute('data-proj'); syncProjSeg(); });
  });
  $('qualitySel').addEventListener('change', function () { state.quality = this.value; });

  /* ---------- 각도 흐름 (미니 미리보기 + 저장/적용) ---------- */
  var flowCanvas = $('flowCanvas');
  function drawFlow() {
    var ctx = flowCanvas.getContext('2d');
    var W = flowCanvas.width, H = flowCanvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#10151a'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1;
    for (var g = 1; g < 4; g++) { ctx.beginPath(); ctx.moveTo(0, H * g / 4); ctx.lineTo(W, H * g / 4); ctx.stroke(); }
    var pts = state.flowPoints;
    if (pts.length < 2) {
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('화면을 드래그하면 각도가 움직인 경로가 여기에 그려져요', W / 2, H / 2);
      return;
    }
    ctx.strokeStyle = '#2dd4b4'; ctx.lineWidth = 2.5; ctx.beginPath();
    pts.forEach(function (p, i) {
      var x = ((p.yaw + 180) / 360) * W;
      var y = ((90 - p.pitch) / 180) * H;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    var last = pts[pts.length - 1];
    ctx.fillStyle = '#e8930c'; ctx.beginPath();
    ctx.arc(((last.yaw + 180) / 360) * W, ((90 - last.pitch) / 180) * H, 5, 0, 7); ctx.fill();
  }
  function renderFlowList() {
    var sel = $('flowList');
    sel.innerHTML = '';
    if (state.flows.length === 0) {
      var opt = document.createElement('option'); opt.textContent = '저장된 흐름 없음'; sel.appendChild(opt);
      return;
    }
    state.flows.forEach(function (f) {
      var o = document.createElement('option'); o.value = f.id; o.textContent = f.name + ' (' + f.points.length + '점)'; sel.appendChild(o);
    });
  }
  var FLOW_STORAGE_KEY = 'orbit360-flows';
  function saveFlowsToStorage() {
    try { localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(state.flows)); } catch (e) { /* 저장 공간 없음 */ }
  }
  function loadFlowsFromStorage() {
    try {
      // v1에서 쓰던 키도 읽어서 옮겨 옵니다.
      var raw = localStorage.getItem(FLOW_STORAGE_KEY) || localStorage.getItem('insta360-editor-flows');
      if (raw) state.flows = JSON.parse(raw) || [];
    } catch (e) { state.flows = []; }
  }
  $('flowSaveBtn').addEventListener('click', function () {
    if (state.flowPoints.length < 2) { toast('먼저 화면을 드래그해서 각도 경로를 만들어 주세요'); return; }
    var name = ($('flowNameInput').value || '').trim() || ('흐름 ' + (state.flows.length + 1));
    state.flows.push({ id: uid('flow'), name: name, points: state.flowPoints.slice() });
    saveFlowsToStorage(); renderFlowList();
    $('flowNameInput').value = '';
    toast('흐름을 저장했어요 — ' + name);
  });
  $('flowClearBtn').addEventListener('click', function () {
    state.flowPoints = []; drawFlow();
    toast('흐름을 지웠어요');
  });
  $('flowApplyBtn').addEventListener('click', function () {
    var id = $('flowList').value;
    var flow = state.flows.find(function (f) { return f.id === id; });
    if (!flow) { toast('적용할 흐름을 먼저 골라주세요'); return; }
    var clip = activeClip();
    if (!clip || clip.kind !== '360') { toast('360 클립을 먼저 골라주세요'); return; }
    var range = clipRange(clip);
    var dur = Math.max(0.1, range.end - range.start);
    state.keyframes = flow.points.map(function (p) {
      return {
        time: Math.round((range.start + p.t * dur) * 10) / 10,
        yaw: p.yaw, pitch: p.pitch, roll: 0, fov: p.fov, proj: state.proj,
      };
    });
    sortKfs(); renderKfUI(); saveClipKeyframes();
    toast('흐름을 적용했어요 — 키프레임 ' + state.keyframes.length + '개가 만들어졌어요');
  });

  /* ---------- 파일 불러오기 ---------- */
  var objectUrl = null;
  function loadFile(file) {
    if (!file) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    state.keyframes = []; renderKfUI();
    setAngles({ yaw: 0, pitch: 0, roll: 0, fov: 75 });
    if (file.type.indexOf('video') === 0) {
      state.sourceType = 'video';
      video.src = objectUrl; video.loop = false; video.muted = false;
      $('fileName').textContent = file.name;
      $('srcBadge').textContent = '내 영상 · 360°';
      video.addEventListener('loadeddata', function () { uploadTexture(video); }, { once: true });
      toast('영상을 불러왔어요. 드래그로 각도를 잡아보세요');
    } else if (file.type.indexOf('image') === 0) {
      state.sourceType = 'image'; state.demoTime = 0;
      var im = new Image();
      im.onload = function () { imgEl = im; uploadTexture(im); renderKfUI(); updateTimeUI(); };
      im.src = objectUrl;
      $('fileName').textContent = file.name;
      $('srcBadge').textContent = '내 사진 · 360°';
      toast('360 사진을 불러왔어요');
    } else {
      toast('영상 또는 이미지 파일을 골라주세요');
      return;
    }
    setPlaying(false); seekTo(0); renderKfUI(); setStep(2);
  }
  $('pickBtn').addEventListener('click', function () { $('fileInput').click(); });
  $('fileInput').addEventListener('change', function () { loadFile(this.files[0]); this.value = ''; });
  $('demoBtn').addEventListener('click', function () {
    state.sourceType = 'demo'; state.demoTime = 0; state.keyframes = []; renderKfUI();
    video.pause(); video.removeAttribute('src'); video.load();
    flatVideo.pause(); flatVideo.removeAttribute('src'); flatVideo.load();
    canvas.style.display = ''; flatVideo.style.display = 'none';
    uploadTexture(demoCanvas);
    $('fileName').textContent = '샘플 파노라마 (체험용)';
    $('srcBadge').textContent = '샘플 · 360°';
    setAngles({ yaw: 0, pitch: 0, roll: 0, fov: 75 }); setPlaying(false); updateTimeUI();
    toast('샘플 파노라마로 돌아왔어요');
  });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('drag'); }); });
  drop.addEventListener('drop', function (e) { loadFile(e.dataTransfer.files[0]); });
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) { e.preventDefault(); });

  /* ---------- 클립 (타임라인 단위) ---------- */
  function addClip(clip) {
    state.clips.push(clip);
    state.activeClipId = clip.id;
    renderTimeline();
    loadClipIntoViewer(clip);
    return clip;
  }
  function loadClipIntoViewer(clip) {
    saveClipKeyframes();
    state.activeClipId = clip.id;
    state.keyframes = (clip.keyframes || []).map(function (k) { return { time: k.time, yaw: k.yaw, pitch: k.pitch, roll: k.roll, fov: k.fov, proj: k.proj }; });
    state.flowPoints = [];
    drawFlow();
    setAngles({ yaw: 0, pitch: 0, roll: 0, fov: 75 });
    setPlaying(false);
    $('trimInInput').value = clip.trimIn || 0;
    $('trimOutInput').value = clip.trimOut || 0;
    if (clip.kind === '360') {
      state.sourceType = 'video';
      canvas.style.display = ''; flatVideo.style.display = 'none';
      flatVideo.pause();
      video.src = fileUrl(clip.stitchedPath || clip.sourcePath);
      video.loop = false;
      $('fileName').textContent = clip.name;
      $('srcBadge').textContent = '360 클립 · ' + clip.name;
      video.addEventListener('loadeddata', function () {
        uploadTexture(video);
        clip.duration = video.duration || clip.duration || 0;
        renderTimeline();
        seekTo(clip.trimIn || 0);
        updateTimeUI();
      }, { once: true });
    } else {
      state.sourceType = 'flat';
      canvas.style.display = 'none'; flatVideo.style.display = '';
      video.pause();
      flatVideo.src = fileUrl(clip.sourcePath);
      flatVideo.loop = false;
      $('fileName').textContent = clip.name;
      $('srcBadge').textContent = '폰 영상 · ' + clip.name;
      flatVideo.addEventListener('loadeddata', function () {
        clip.duration = flatVideo.duration || clip.duration || 0;
        renderTimeline();
        seekTo(clip.trimIn || 0);
        updateTimeUI();
      }, { once: true });
    }
    renderKfUI();
    renderTimeline();
    setStep(2);
    refreshVrHint();
  }

  /* ---------- 도구 상태 (데스크톱) ---------- */
  async function refreshTools() {
    var box = $('toolStatus');
    if (!IS_DESKTOP) { box.hidden = true; return; }
    box.hidden = false;
    try {
      var res = await api.toolsStatus();
      state.tools = res;
      var s = res.status;
      var missing = [];
      if (!s['insta360-stitch'].ok) missing.push('insta360-stitch');
      if (!s.ffmpeg.ok) missing.push('ffmpeg');
      if (!s.ffprobe.ok) missing.push('ffprobe');
      if (missing.length === 0) {
        box.classList.add('ok');
        $('toolStatusTitle').textContent = '준비 완료';
        $('toolStatusBody').textContent = 'insta360-stitch · ffmpeg · ffprobe가 모두 설치돼 있어요. .insv 원본 변환까지 바로 쓸 수 있어요.';
      } else {
        box.classList.remove('ok');
        $('toolStatusTitle').textContent = '설치가 필요해요';
        $('toolStatusBody').textContent = '없음: ' + missing.join(', ') + ' — .insv 변환을 쓰려면 설치가 필요해요. 360 MP4는 설치 없이 바로 열 수 있어요. 설치 안내를 눌러주세요.';
      }
    } catch (e) {
      $('toolStatusTitle').textContent = '확인하지 못했어요';
      $('toolStatusBody').textContent = String(e.message || e);
    }
  }
  $('toolHelpBtn').addEventListener('click', function () { showSetupHelp(); });
  function showSetupHelp() {
    if ((state.tools && state.tools.platform === 'win32') || /Windows/i.test(navigator.userAgent)) {
      alert('윈도우에서 360 MP4 열기·편집은 바로 할 수 있어요.\n\nFFmpeg/FFprobe는 MP4 내보내기에 필요해요. ffmpeg.org/download.html에서 윈도우 빌드를 받아 bin 폴더를 PATH에 추가한 뒤 앱을 다시 시작하세요.\n\nInsta360 .insv 원본은 우선 Insta360 Studio에서 360 MP4로 내보내고 이 앱에서 여세요.');
      return;
    }
    toast('설치 안내: 맥 터미널에서 brew install ffmpeg, cargo install insta360-stitch-cli');
    alert(
      '맥에 설치할 것\n\n' +
      '1) ffmpeg: brew install ffmpeg\n' +
      '   (Homebrew가 없으면 https://brew.sh 에서 먼저 설치)\n' +
      '2) insta360-stitch: cargo install insta360-stitch-cli\n' +
      '   (Rust가 없으면 https://rustup.rs 에서 rustup 설치 후 위 명령 실행)\n' +
      '   또는 GitHub 릴리스 바이너리: github.com/rgryta/insta360-stitch\n\n' +
      '설치 뒤 앱을 다시 시작하면 .insv 파일을 바로 열 수 있어요.'
    );
  }

  /* ---------- .insv 열기 · 변환 (데스크톱) ---------- */
  var convByPath = {}; // 입력 경로 → 화면의 변환 항목 id
  function convertBoxEl() { return $('convertBox'); }
  function showConvertProgress(id, fileName, percent, stage, detail) {
    var box = convertBoxEl();
    var el = document.getElementById('conv-' + id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'batch-item'; el.id = 'conv-' + id;
      el.innerHTML = '<div class="row"><b></b><span class="st"></span></div><progress max="100" value="0"></progress><div class="det" style="color:var(--muted)"></div>';
      box.appendChild(el);
    }
    el.querySelector('b').textContent = fileName;
    el.querySelector('.st').textContent = stage + (percent != null ? ' ' + Math.round(percent) + '%' : '');
    el.querySelector('progress').value = percent != null ? percent : 0;
    el.querySelector('.det').textContent = detail || '';
  }
  async function openInsvFiles() {
    if (!IS_DESKTOP) { toast('이 기능은 Mac 데스크톱 앱에서만 돼요'); return; }
    var paths = await api.openFiles({
      title: '.insv 파일 열기',
      multiple: true,
      filters: [
        { name: 'Insta360 원본 (.insv/.insp)', extensions: ['insv', 'insp'] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    if (!paths || !paths.length) return;
    for (var i = 0; i < paths.length; i++) {
      await convertOneInsv(paths[i]);
    }
  }
  async function convertOneInsv(inputPath) {
    var id = uid('conv');
    convByPath[inputPath] = id;
    var fileName = baseName(inputPath);
    var isPhoto = /\.insp$/i.test(inputPath);
    showConvertProgress(id, fileName, 0, '준비 중', '');
    try {
      var quality = $('convertSpeedSel').value === 'fast' ? 'fast' : state.quality;
      var res = await api.convertInsv({
        inputPath: inputPath,
        quality: quality,
        width: quality === '1080' ? 3840 : 7680,
        stabilization: 'lock',
      });
      var out = res.outputPath;
      showConvertProgress(id, fileName, 100, '완료', out);
      if (isPhoto) {
        toast('360 사진을 변환했어요 — ' + baseName(out));
        return { outputPath: out, kind: 'photo' };
      }
      var media = null;
      try { media = await api.probeMedia(out); } catch (e) { /* 정보가 없어도 진행 */ }
      var clip = addClip({
        id: uid('clip'),
        kind: '360',
        name: fileName,
        sourcePath: inputPath,
        stitchedPath: out,
        trimIn: 0, trimOut: 0, speed: 1,
        transitionAfter: 'none',
        keyframes: [],
        duration: media ? media.duration : 0,
      });
      toast('변환이 끝났어요 — 타임라인에 올렸어요');
      return { outputPath: out, clip: clip };
    } catch (e) {
      var cancelled = /cancelled/i.test(String(e.message || ''));
      showConvertProgress(id, fileName, 0, cancelled ? '취소됨' : '실패', String(e.message || e).slice(0, 200));
      toast(cancelled ? '변환을 취소했어요' : '변환에 실패했어요: ' + String(e.message || e).slice(0, 120));
      return null;
    }
  }
  $('openInsvBtn').addEventListener('click', openInsvFiles);

  /* ---------- 360 MP4 바로 열기 (범용 360 — GoPro Max, Ricoh Theta 등) ---------- */
  async function open360Mp4Files() {
    if (!IS_DESKTOP) { toast('이 기능은 Mac 데스크톱 앱에서만 돼요'); return; }
    var paths = await api.openFiles({
      title: '360 MP4 열기',
      multiple: true,
      filters: [
        { name: '360 영상', extensions: ['mp4', 'mov', 'm4v'] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    if (!paths || !paths.length) return;
    for (var i = 0; i < paths.length; i++) {
      var media = null;
      try { media = await api.probeMedia(paths[i]); } catch (e) { /* 정보가 없어도 진행 */ }
      addClip({
        id: uid('clip'),
        kind: '360',
        name: baseName(paths[i]),
        sourcePath: paths[i],
        stitchedPath: null, // 이미 스티칭된 360 MP4라 변환이 필요 없습니다
        trimIn: 0, trimOut: 0, speed: 1,
        transitionAfter: 'none',
        keyframes: [],
        duration: media ? media.duration : 0,
      });
    }
    toast('360 영상 ' + paths.length + '개를 타임라인에 올렸어요');
  }
  $('open360Mp4Btn').addEventListener('click', open360Mp4Files);

  /* ---------- 폰 영상 추가 ---------- */
  async function addPhoneVideos() {
    var paths = [];
    if (IS_DESKTOP) {
      paths = await api.openFiles({
        title: '폰 영상 추가',
        multiple: true,
        filters: [{ name: '영상', extensions: ['mp4', 'mov', 'm4v'] }],
      });
    } else {
      toast('이 기능은 Mac 데스크톱 앱에서만 돼요');
      return;
    }
    for (var i = 0; i < paths.length; i++) {
      var media = null;
      try { media = await api.probeMedia(paths[i]); } catch (e) { /* 정보가 없어도 진행 */ }
      addClip({
        id: uid('clip'),
        kind: 'flat',
        name: baseName(paths[i]),
        sourcePath: paths[i],
        stitchedPath: null,
        trimIn: 0, trimOut: 0, speed: 1,
        transitionAfter: 'none',
        keyframes: [],
        duration: media ? media.duration : 0,
      });
    }
    if (paths.length) toast('폰 영상 ' + paths.length + '개를 타임라인에 올렸어요');
  }
  $('addPhoneBtn').addEventListener('click', addPhoneVideos);

  /* ---------- 여러 개 한 번에 변환 ---------- */
  $('batchBtn').addEventListener('click', async function () {
    if (!IS_DESKTOP) { toast('이 기능은 Mac 데스크톱 앱에서만 돼요'); return; }
    var paths = await api.openFiles({
      title: '여러 .insv 파일 선택',
      multiple: true,
      filters: [{ name: 'Insta360 원본 (.insv/.insp)', extensions: ['insv', 'insp'] }],
    });
    if (!paths || !paths.length) return;
    var list = $('batchList');
    list.innerHTML = '';
    for (var i = 0; i < paths.length; i++) {
      (function (p) {
        var el = document.createElement('div');
        el.className = 'batch-item';
        el.innerHTML = '<div class="row"><b></b><span class="st">대기 중</span></div><progress max="100" value="0"></progress>';
        el.querySelector('b').textContent = baseName(p);
        list.appendChild(el);
        el._bar = el.querySelector('progress');
        el._st = el.querySelector('.st');
        p._el = el;
      })(paths[i]);
    }
    for (var j = 0; j < paths.length; j++) {
      (function (p) {
        p._el.querySelector('.st').textContent = '변환 중';
      })(paths[j]);
      var done = await convertOneInsv(paths[j]);
      (function (p) {
        p._el.querySelector('.st').textContent = done ? '완료' : '실패';
        p._el.querySelector('.st').className = 'st ' + (done ? 'done' : 'err');
        p._el.querySelector('progress').value = done ? 100 : 0;
      })(paths[j]);
    }
    toast('한 번에 변환이 끝났어요 — ' + paths.length + '개');
  });

  /* ---------- 앞뒤 자르기 ---------- */
  $('trimApplyBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) { toast('자기는 클립을 먼저 골라주세요'); return; }
    var start = Math.max(0, parseFloat($('trimInInput').value) || 0);
    var end = Math.max(0, parseFloat($('trimOutInput').value) || 0);
    var d = clip.duration || curDuration();
    if (end > 0 && end <= start) { toast('끝 시간은 시작 시간보다 커야 해요'); return; }
    if (end > 0 && end > d) { toast('끝 시간은 영상 길이(' + fmt(d) + ')를 넘을 수 없어요'); return; }
    clip.trimIn = start;
    clip.trimOut = end;
    renderTimeline();
    seekTo(start);
    toast('앞뒤 자르기를 적용했어요 — ' + fmt(start) + '부터 ' + (end > 0 ? fmt(end) + '까지' : '끝까지'));
  });
  $('trimResetBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) return;
    clip.trimIn = 0; clip.trimOut = 0;
    $('trimInInput').value = 0; $('trimOutInput').value = 0;
    renderTimeline(); seekTo(0);
    toast('자르기를 해제했어요');
  });

  /* ---------- 타임라인 UI ---------- */
  var TRANS_LABELS = { none: '전환 없음', fade: '페이드', wipe: '와이프', zoom: '줌' };
  function renderTimeline() {
    var strip = $('timelineStrip');
    strip.innerHTML = '';
    if (state.clips.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'tl-empty';
      empty.textContent = '아직 클립이 없어요. 위에서 .insv 파일이나 폰 영상을 불러오면 여기에 쌓여요.';
      strip.appendChild(empty);
    }
    state.clips.forEach(function (clip, idx) {
      var card = document.createElement('div');
      card.className = 'tl-clip' + (clip.id === state.activeClipId ? ' active' : '');
      var range = clipRange(clip);
      var len = Math.max(0, range.end - range.start);
      var pct = clip.duration > 0 ? (len / clip.duration * 100) : 100;
      card.innerHTML =
        '<div class="kind">' + (clip.kind === '360' ? '360 클립' : '폰 영상') + '</div>' +
        '<div class="name"></div>' +
        '<div class="meta">' + fmt(len) + ' · ' + fmt(range.start) + '–' + fmt(range.end) + '</div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div>';
      card.querySelector('.name').textContent = clip.name;
      if (idx < state.clips.length - 1) {
        var sel = document.createElement('select');
        sel.setAttribute('aria-label', '다음 클립으로 넘어갈 때 화면 전환');
        Object.keys(TRANS_LABELS).forEach(function (k) {
          var o = document.createElement('option'); o.value = k; o.textContent = '전환: ' + TRANS_LABELS[k];
          if (clip.transitionAfter === k) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', function (e) { e.stopPropagation(); clip.transitionAfter = this.value; });
        sel.addEventListener('click', function (e) { e.stopPropagation(); });
        card.appendChild(sel);
      }
      var tools = document.createElement('div');
      tools.className = 'timeline-tools';
      var prev = document.createElement('button'); prev.className = 'btn small'; prev.textContent = '◀';
      prev.disabled = idx === 0;
      prev.addEventListener('click', function (e) { e.stopPropagation(); moveClip(idx, -1); });
      var next = document.createElement('button'); next.className = 'btn small'; next.textContent = '▶';
      next.disabled = idx === state.clips.length - 1;
      next.addEventListener('click', function (e) { e.stopPropagation(); moveClip(idx, 1); });
      var del = document.createElement('button'); del.className = 'btn small danger'; del.textContent = '삭제';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        state.clips.splice(idx, 1);
        if (state.activeClipId === clip.id && state.clips.length) loadClipIntoViewer(state.clips[Math.max(0, idx - 1)]);
        else renderTimeline();
        toast('클립을 타임라인에서 뺐어요');
      });
      tools.appendChild(prev); tools.appendChild(next); tools.appendChild(del);
      card.appendChild(tools);
      card.addEventListener('click', function () { loadClipIntoViewer(clip); });
      strip.appendChild(card);
      if (idx < state.clips.length - 1) {
        var arrow = document.createElement('div');
        arrow.className = 'tl-trans';
        arrow.textContent = '→';
        arrow.title = '전환: ' + TRANS_LABELS[clip.transitionAfter || 'none'];
        strip.appendChild(arrow);
      }
    });
    var total = state.clips.reduce(function (sum, c) { var r = clipRange(c); return sum + (r.end - r.start); }, 0);
    $('timelineTotal').textContent = state.clips.length ? ('총 ' + state.clips.length + '개 클립 · ' + fmt(total)) : '클립 없음';
  }
  function moveClip(idx, dir) {
    var j = idx + dir;
    if (j < 0 || j >= state.clips.length) return;
    var tmp = state.clips[idx]; state.clips[idx] = state.clips[j]; state.clips[j] = tmp;
    renderTimeline();
  }
  $('splitBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) { toast('나눌 클립을 먼저 골라주세요'); return; }
    var t = curTime();
    var range = clipRange(clip);
    if (t <= range.start + 0.5 || t >= range.end - 0.5) { toast('클립 중간 위치에서 나눠주세요'); return; }
    saveClipKeyframes();
    var idx = state.clips.indexOf(clip);
    var second = {
      id: uid('clip'), kind: clip.kind, name: clip.name + ' (2)',
      sourcePath: clip.sourcePath, stitchedPath: clip.stitchedPath,
      trimIn: t, trimOut: clip.trimOut, speed: clip.speed || 1,
      transitionAfter: clip.transitionAfter || 'none',
      keyframes: (clip.keyframes || []).filter(function (k) { return k.time > t; }),
      duration: clip.duration,
    };
    clip.trimOut = t;
    clip.keyframes = (clip.keyframes || []).filter(function (k) { return k.time <= t; });
    state.clips.splice(idx + 1, 0, second);
    renderTimeline();
    toast('클립을 ' + fmt(t) + ' 위치에서 둘로 나눴어요');
  });
  $('moveLeftBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) return;
    moveClip(state.clips.indexOf(clip), -1);
  });
  $('moveRightBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) return;
    moveClip(state.clips.indexOf(clip), 1);
  });
  $('removeClipBtn').addEventListener('click', function () {
    var clip = activeClip();
    if (!clip) { toast('지울 클립을 먼저 골라주세요'); return; }
    var idx = state.clips.indexOf(clip);
    state.clips.splice(idx, 1);
    if (state.clips.length) loadClipIntoViewer(state.clips[Math.max(0, idx - 1)]);
    else { state.activeClipId = null; renderTimeline(); }
    toast('클립을 타임라인에서 뺐어요');
  });

  /* ---------- 내보내기 ---------- */
  var exporting = false;
  var exportDims = {
    '9:16': { '1080': [1080, 1920], '4K': [2160, 3840] },
    '16:9': { '1080': [1920, 1080], '4K': [3840, 2160] },
    '1:1': { '1080': [1080, 1080], '4K': [2160, 2160] },
    '4:5': { '1080': [1080, 1350], '4K': [2160, 2700] },
  };
  var audioCtx = null, audioDest = null, audioSources = {};
  function exportAudioTrack() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (!audioDest) audioDest = audioCtx.createMediaStreamDestination();
      [video, flatVideo].forEach(function (el) {
        if (!audioSources[el.id]) {
          var src = audioCtx.createMediaElementSource(el);
          src.connect(audioDest);
          src.connect(audioCtx.destination);
          audioSources[el.id] = src;
        }
      });
      var tracks = audioDest.stream.getAudioTracks();
      return tracks.length ? tracks[0] : null;
    } catch (e) { return null; }
  }
  function pickRecorderMime() {
    var cands = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    for (var i = 0; i < cands.length; i++) {
      try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(cands[i])) return cands[i]; } catch (e) { /* 계속 */ }
    }
    return '';
  }
  function waitEvent(el, name) {
    return new Promise(function (resolve) { el.addEventListener(name, resolve, { once: true }); });
  }
  async function playClipToCanvas(clip, drawCtx, EW, EH, prevCanvas, transition, progressFn) {
    var el = clip.kind === '360' ? video : flatVideo;
    var src = clip.kind === '360' ? toUrl(clip.stitchedPath || clip.sourcePath) : toUrl(clip.sourcePath);
    if (el.getAttribute('src') !== src) {
      el.src = src;
      await waitEvent(el, 'loadedmetadata');
    }
    el.playbackRate = clip.speed || 1;
    var range = clipRange(clip);
    el.currentTime = range.start;
    video.muted = clip.kind !== '360';
    flatVideo.muted = clip.kind !== 'flat';
    await el.play().catch(function () {});
    var transDur = 0.6;
    var lastT = -1, lastChange = Date.now();
    return new Promise(function (resolve) {
      function frame() {
        var t = el.currentTime || 0;
        if (t !== lastT) { lastT = t; lastChange = Date.now(); }
        if (t >= range.end || el.ended || Date.now() - lastChange > 5000) {
          el.pause();
          prevCanvas.getContext('2d').drawImage(drawCtx.canvas, 0, 0);
          resolve();
          return;
        }
        progressFn(t - range.start);
        var transU = null;
        if (transition && transition !== 'none' && t - range.start < transDur) transU = (t - range.start) / transDur;
        drawCtx.fillStyle = '#000'; drawCtx.fillRect(0, 0, EW, EH);
        if (transU !== null) drawCtx.drawImage(prevCanvas, 0, 0, EW, EH);
        if (clip.kind === '360') {
          applyKeyframesAt(t);
          render();
          if (transU === null) {
            drawCtx.drawImage(canvas, 0, 0, EW, EH);
          } else if (transition === 'fade') {
            drawCtx.globalAlpha = transU; drawCtx.drawImage(canvas, 0, 0, EW, EH); drawCtx.globalAlpha = 1;
          } else if (transition === 'wipe') {
            drawCtx.save(); drawCtx.beginPath(); drawCtx.rect(0, 0, EW * transU, EH); drawCtx.clip();
            drawCtx.drawImage(canvas, 0, 0, EW, EH); drawCtx.restore();
          } else { // zoom
            var s = 1.15 - 0.15 * transU;
            var w = EW * s, h = EH * s;
            drawCtx.globalAlpha = transU;
            drawCtx.drawImage(canvas, (EW - w) / 2, (EH - h) / 2, w, h);
            drawCtx.globalAlpha = 1;
          }
        } else {
          if (transU === null) {
            drawCtx.drawImage(el, 0, 0, EW, EH);
          } else if (transition === 'fade') {
            drawCtx.globalAlpha = transU; drawCtx.drawImage(el, 0, 0, EW, EH); drawCtx.globalAlpha = 1;
          } else if (transition === 'wipe') {
            drawCtx.save(); drawCtx.beginPath(); drawCtx.rect(0, 0, EW * transU, EH); drawCtx.clip();
            drawCtx.drawImage(el, 0, 0, EW, EH); drawCtx.restore();
          } else {
            var s2 = 1.15 - 0.15 * transU;
            var w2 = EW * s2, h2 = EH * s2;
            drawCtx.globalAlpha = transU;
            drawCtx.drawImage(el, (EW - w2) / 2, (EH - h2) / 2, w2, h2);
            drawCtx.globalAlpha = 1;
          }
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }
  async function exportVideo() {
    if (exporting) { toast('지금 내보내는 중이에요'); return; }
    if (!IS_DESKTOP) { toast('내보내기는 Mac 데스크톱 앱에서 돼요'); return; }
    var dims = (exportDims[state.ratio] || exportDims['9:16'])[state.quality] || [1080, 1920];
    var EW = dims[0], EH = dims[1];
    var outPath = await api.saveFile({
      title: '영상 저장',
      defaultPath: 'orbit360-' + state.ratio.replace(':', 'x') + '-' + state.quality + '.mp4',
      filters: [{ name: 'MP4 영상', extensions: ['mp4'] }],
    });
    if (!outPath) return;
    exporting = true;
    $('recordBtn').disabled = true;
    $('recordBtn').textContent = '내보내는 중…';
    // 미리보기 위에 REC 표시 + 경과 시간
    $('recBadge').classList.add('on');
    var exportStart = Date.now();
    var recTimer = setInterval(function () {
      var s = Math.floor((Date.now() - exportStart) / 1000);
      $('recTime').textContent = ('0' + Math.floor(s / 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2);
    }, 500);
    var note = $('exportNote');
    try {
      var exportCanvas = document.createElement('canvas');
      exportCanvas.width = EW; exportCanvas.height = EH;
      var ctx2d = exportCanvas.getContext('2d');
      var prevCanvas = document.createElement('canvas');
      prevCanvas.width = EW; prevCanvas.height = EH;
      var stream = exportCanvas.captureStream(30);
      var audioTrack = exportAudioTrack();
      if (audioTrack) stream.addTrack(audioTrack);
      var mime = pickRecorderMime();
      var recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: state.quality === '4K' ? 45000000 : 12000000 } : { videoBitsPerSecond: 12000000 });
      var chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      var stopped = new Promise(function (resolve) { recorder.onstop = resolve; });
      recorder.start(500);
      if (state.clips.length > 0) {
        var total = state.clips.reduce(function (s, c) { var r = clipRange(c); return s + (r.end - r.start); }, 0);
        var doneSec = 0;
        for (var i = 0; i < state.clips.length; i++) {
          var clip = state.clips[i];
          var transition = i === 0 ? 'none' : (state.clips[i - 1].transitionAfter || 'none');
          note.textContent = '내보내는 중… 클립 ' + (i + 1) + '/' + state.clips.length + ' — ' + clip.name;
          var base = doneSec;
          await playClipToCanvas(clip, ctx2d, EW, EH, prevCanvas, transition, function (sec) {
            var pct = total > 0 ? Math.round((base + sec) / total * 100) : 0;
            note.textContent = '내보내는 중… ' + pct + '% (클립 ' + (i + 1) + '/' + state.clips.length + ')';
          });
          var r = clipRange(clip);
          doneSec += (r.end - r.start);
        }
      } else if (state.sourceType === 'video' || state.sourceType === 'flat') {
        // 타임라인이 없을 때: 지금 보는 영상 하나를 그대로 내보내기
        var el = state.sourceType === 'video' ? video : flatVideo;
        var d = curDuration();
        note.textContent = '내보내는 중… 0%';
        var pseudo = {
          kind: state.sourceType === 'video' ? '360' : 'flat',
          sourcePath: el.getAttribute('src') || '',
          stitchedPath: el.getAttribute('src') || '',
          trimIn: 0, trimOut: d, speed: 1, duration: d,
        };
        // file:// src는 이미 로드돼 있으므로 playClipToCanvas의 src 비교가 맞음
        await playClipToCanvas(pseudo, ctx2d, EW, EH, prevCanvas, 'none', function (sec) {
          note.textContent = '내보내는 중… ' + Math.round(sec / Math.max(1, d) * 100) + '%';
        });
      } else {
        // 데모/사진: 10초 동안 천천히 좌우로 둘러보기
        var totalSec = 10, startYaw = -35, endYaw = 35;
        var startTime = performance.now();
        await new Promise(function (resolve) {
          function frame() {
            var el2 = (performance.now() - startTime) / 1000;
            if (el2 >= totalSec) { resolve(); return; }
            var u = el2 / totalSec;
            setAngles({ yaw: startYaw + (endYaw - startYaw) * u }, false);
            render();
            ctx2d.drawImage(canvas, 0, 0, EW, EH);
            note.textContent = '내보내는 중… ' + Math.round(u * 100) + '% (샘플 10초)';
            requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
      }
      recorder.stop();
      await stopped;
      video.muted = false; flatVideo.muted = false;
      var blob = new Blob(chunks, { type: mime || 'video/webm' });
      var buf = new Uint8Array(await blob.arrayBuffer());
      note.textContent = '다 됐어요. 저장하는 중…';
      var isMp4 = /mp4/i.test(mime || '');
      var ffmpegOk = state.tools && state.tools.status && state.tools.status.ffmpeg && state.tools.status.ffmpeg.ok;
      var saved = false;
      // ffmpeg이 있으면 목표 화질·비율에 맞게 다시 인코딩 (MP4/WebM 모두)
      if (ffmpegOk) {
        try {
          var tmpPath = await api.writeTemp(buf, isMp4 ? 'mp4' : 'webm');
          await api.reencodeExport({ inputPath: tmpPath, outputPath: outPath, quality: state.quality, ratio: state.ratio });
          saved = true;
        } catch (e) { /* 재인코딩 실패 시 원본 그대로 저장 */ }
      }
      if (!saved) await api.saveRawExport(outPath, buf);
      note.textContent = '저장 완료 — ' + outPath;
      toast('내보내기가 끝났어요');
      setStep(3);
    } catch (e) {
      note.textContent = '내보내기에 실패했어요: ' + String(e.message || e).slice(0, 160);
      toast('내보내기에 실패했어요');
    } finally {
      exporting = false;
      clearInterval(recTimer);
      $('recBadge').classList.remove('on');
      $('recTime').textContent = '00:00';
      $('recordBtn').disabled = false;
      $('recordBtn').textContent = '● 영상으로 내보내기';
      video.muted = false; flatVideo.muted = false;
      setPlaying(false);
    }
  }
  $('recordBtn').addEventListener('click', exportVideo);

  /* ---------- PNG 스틸 ---------- */
  $('snapBtn').addEventListener('click', async function () {
    if (!IS_DESKTOP) { toast('스틸 저장은 Mac 데스크톱 앱에서 돼요'); return; }
    render();
    var c = document.createElement('canvas');
    var dims = (exportDims[state.ratio] || exportDims['9:16'])[state.quality] || [1080, 1920];
    c.width = dims[0]; c.height = dims[1];
    var x = c.getContext('2d');
    if (state.sourceType === 'flat') x.drawImage(flatVideo, 0, 0, c.width, c.height);
    else x.drawImage(canvas, 0, 0, c.width, c.height);
    var outPath = await api.saveFile({
      title: '스틸 이미지 저장',
      defaultPath: 'orbit360-still.png',
      filters: [{ name: 'PNG 이미지', extensions: ['png'] }],
    });
    if (!outPath) return;
    var blob = await new Promise(function (resolve) { c.toBlob(resolve, 'image/png'); });
    if (!blob) { toast('스틸을 만들지 못했어요'); return; }
    await api.saveRawExport(outPath, new Uint8Array(await blob.arrayBuffer()));
    toast('스틸을 저장했어요 — ' + outPath);
  });

  /* ---------- VR로 보기 (Meta Quest) ---------- */
  var vrRunning = false;
  var vrFileName = null;

  function currentVrFilePath() {
    // 지금 보고 있는 360 클립의 디스크 파일 경로. 없으면 null.
    var clip = activeClip();
    if (clip && clip.kind === '360') return clip.stitchedPath || clip.sourcePath;
    return null;
  }

  function renderVrUI(status) {
    var line = $('vrStatusLine');
    var startBtn = $('vrStartBtn');
    var stopBtn = $('vrStopBtn');
    var info = $('vrInfo');
    if (!status || !status.running) {
      vrRunning = false;
      line.textContent = '서버 꺼짐 — 360 클립을 먼저 열어주세요';
      line.classList.remove('on');
      startBtn.disabled = false;
      stopBtn.disabled = true;
      info.hidden = true;
      return;
    }
    vrRunning = true;
    vrFileName = status.fileName;
    var addr = status.lanUrl || status.url;
    line.textContent = '서버 켜짐 — ' + addr + ' (' + status.fileName + ')';
    line.classList.add('on');
    $('vrUrl').textContent = addr;
    if (status.qrDataUrl) {
      $('vrQr').src = status.qrDataUrl;
      $('vrQr').hidden = false;
    } else {
      $('vrQr').hidden = true;
    }
    startBtn.disabled = true;
    stopBtn.disabled = false;
    info.hidden = false;
  }

  function refreshVrHint() {
    // 다른 클립으로 옮겼는데 서버가 켜져 있으면, 서버가 보여주는 파일과 다를 수 있음을 알립니다.
    if (!vrRunning) return;
    var current = currentVrFilePath();
    var base = current ? baseName(current) : null;
    if (base && base !== vrFileName) {
      $('vrStatusLine').textContent = '서버 켜짐 — 지금 보는 클립(' + base + ')과 다를 수 있어요. 다시 시작하면 지금 클립을 보여줘요';
    }
  }

  $('vrStartBtn').addEventListener('click', async function () {
    if (!IS_DESKTOP || !api || !api.vrStart) { toast('이 기능은 Mac 데스크톱 앱에서만 돼요'); return; }
    var filePath = currentVrFilePath();
    if (!filePath) { toast('360 클립을 먼저 열어주세요 — 360 MP4를 열거나 .insv를 변환하면 돼요'); return; }
    $('vrStatusLine').textContent = '서버 시작하는 중…';
    try {
      var status = await api.vrStart(filePath);
      renderVrUI(status);
      toast('VR 서버가 켜졌어요 — 퀘스트 브라우저에서 주소를 열어주세요');
    } catch (e) {
      $('vrStatusLine').textContent = '서버 시작 실패 — ' + String(e.message || e).slice(0, 120);
      toast('VR 서버 시작에 실패했어요: ' + String(e.message || e).slice(0, 120));
    }
  });
  $('vrStopBtn').addEventListener('click', async function () {
    if (!api || !api.vrStop) return;
    try { renderVrUI(await api.vrStop()); } catch (e) { renderVrUI(null); }
    toast('VR 서버를 껐어요');
  });

  /* ---------- 프로젝트 저장/불러오기 ---------- */
  function buildProjectJSON() {
    // project.js의 .insta360proj 형식 (app/version/settings/clips/flows)
    return JSON.stringify({
      app: 'orbit360-studio',
      version: 1,
      name: state.projectName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      settings: {
        ratio: state.ratio,
        quality: state.quality === '4K' ? '4k' : '1080',
        speed: 1,
      },
      clips: state.clips.map(function (c) {
        return {
          id: c.id, kind: c.kind, name: c.name, sourcePath: c.sourcePath, stitchedPath: c.stitchedPath,
          trimIn: c.trimIn, trimOut: c.trimOut, speed: c.speed || 1,
          transitionAfter: c.transitionAfter || 'none',
          keyframes: (c.keyframes || []).map(function (k) {
            return { time: k.time, yaw: k.yaw, pitch: k.pitch, roll: k.roll, fov: k.fov, proj: k.proj || 0 };
          }),
          duration: c.duration || 0,
        };
      }),
      activeClipId: state.activeClipId,
      flows: state.flows,
    }, null, 2);
  }
  async function saveProject() {
    if (!IS_DESKTOP) { toast('프로젝트 저장은 Mac 데스크톱 앱에서 돼요'); return; }
    saveClipKeyframes();
    var json = buildProjectJSON();
    var path = state.projectPath;
    if (!path) {
      path = await api.saveFile({
        title: '프로젝트 저장',
        defaultPath: (state.projectName || '프로젝트') + '.insta360proj',
        filters: [{ name: 'Orbit 360 Studio 프로젝트', extensions: ['insta360proj'] }],
      });
      if (!path) return;
    }
    await api.saveProject(path, json);
    state.projectPath = path;
    state.projectName = baseName(path).replace(/\.insta360proj$/i, '');
    $('projectNameLabel').textContent = state.projectName;
    toast('프로젝트를 저장했어요');
  }
  async function openProject() {
    if (!IS_DESKTOP) { toast('프로젝트 열기는 Mac 데스크톱 앱에서 돼요'); return; }
    var path = await api.openProject();
    if (!path) return;
    var proj = await api.loadProject(path); // 메인에서 검증된 프로젝트 객체
    if (!proj || !Array.isArray(proj.clips)) { toast('프로젝트 형식이 달라요'); return; }
    var check = await api.checkProjectFiles(proj.clips.map(function (c) { return c.stitchedPath || c.sourcePath; }));
    var missing = check.filter(function (c) { return !c.exists; });
    state.clips = proj.clips.map(function (c) {
      return {
        id: c.id || uid('clip'), kind: c.kind, name: c.name, sourcePath: c.sourcePath, stitchedPath: c.stitchedPath,
        trimIn: c.trimIn || 0, trimOut: c.trimOut || 0, speed: c.speed || 1,
        transitionAfter: c.transitionAfter || 'none', keyframes: c.keyframes || [], duration: c.duration || 0,
      };
    });
    state.flows = proj.flows || [];
    state.ratio = (proj.settings && proj.settings.ratio) || proj.ratio || '9:16';
    var q = (proj.settings && proj.settings.quality) || proj.quality || '1080';
    state.quality = String(q).toLowerCase() === '4k' ? '4K' : '1080';
    state.projectPath = path;
    state.projectName = proj.name || baseName(path).replace(/\.insta360proj$/i, '');
    $('projectNameLabel').textContent = state.projectName;
    $('qualitySel').value = state.quality;
    $('ratioSeg').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-ratio') === state.ratio); });
    applyRatio();
    renderFlowList();
    state.activeClipId = proj.activeClipId || (state.clips[0] ? state.clips[0].id : null);
    renderTimeline();
    if (state.activeClipId) {
      var clip = activeClip();
      if (clip) loadClipIntoViewer(clip);
    }
    if (missing.length) toast('프로젝트를 열었어요. 다만 ' + missing.length + '개 파일이 원래 위치에 없어요 — 파일을 옮겼다면 다시 변환해 주세요');
    else toast('프로젝트를 열었어요 — ' + state.clips.length + '개 클립');
  }
  $('saveProjectBtn').addEventListener('click', saveProject);
  $('openProjectBtn').addEventListener('click', openProject);

  /* ---------- 메뉴 (메인 프로세스에서) ---------- */
  if (api && api.onMenu) {
    api.onMenu(function (action) {
      if (action === 'open-insv') openInsvFiles();
      else if (action === 'open-360-mp4') open360Mp4Files();
      else if (action === 'add-phone-video') addPhoneVideos();
      else if (action === 'show-setup-help') showSetupHelp();
      else if (action === 'save-project') saveProject();
      else if (action === 'open-project') openProject();
      else if (action === 'export') exportVideo();
    });
  }

  /* ---------- 메인 루프 · 초기화 ---------- */
  video.addEventListener('timeupdate', function () {
    if (state.sourceType === 'video') { applyKeyframesAt(video.currentTime); updateTimeUI(); }
  });
  flatVideo.addEventListener('timeupdate', function () {
    if (state.sourceType === 'flat') updateTimeUI();
  });
  var lastFrame = performance.now();
  function loop(now) {
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (state.playing && (state.sourceType === 'demo' || state.sourceType === 'image')) {
      state.demoTime += dt;
      var d = curDuration();
      if (d > 0 && state.demoTime > d) state.demoTime = 0;
      applyKeyframesAt(state.demoTime);
      updateTimeUI();
    }
    render();
    requestAnimationFrame(loop);
  }
  window.addEventListener('resize', function () { applyRatio(); });
  function init() {
    initGL();
    applyRatio();
    syncAngleUI();
    syncProjSeg();
    renderKfUI();
    renderTimeline();
    renderFlowList();
    loadFlowsFromStorage();
    renderFlowList();
    drawFlow();
    updateTimeUI();
    setStep(1);
    if (IS_DESKTOP) {
      refreshTools();
      if (api && api.vrStatus) {
        api.vrStatus().then(renderVrUI).catch(function () { /* 서버가 꺼져 있으면 무시 */ });
      }
      api.onConvertProgress(function (p) {
        var rid = convByPath[p.inputPath];
        if (rid) showConvertProgress(rid, p.fileName || baseName(p.inputPath || ''), p.percent, p.stage || '변환 중', p.detail || '');
      });
    }
    requestAnimationFrame(loop);
  }
  init();
})();
