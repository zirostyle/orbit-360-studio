# Orbit 360 Studio

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)
![Electron](https://img.shields.io/badge/Electron-45-47848F.svg)
![Status: early](https://img.shields.io/badge/status-early%20development-orange.svg)

> **Demo:** A demo GIF/screenshots from a real Mac session are planned but not
> included yet — see [Screenshots](#screenshots) and
> [Project status](#project-status--tested-and-not-yet-tested) for what has
> and has not been verified on real hardware.

> 🇰🇷 한국어 한 줄 소개: 어떤 360 카메라 영상이든 열고 각도를 다시 잡아 릴스로 내보내고, Meta Quest에서 바로 VR로 확인할 수 있는 Mac용 360° 영상 편집기입니다.

## What it is

Orbit 360 Studio is a desktop 360° video editor for Mac. It opens any
equirectangular 360 MP4 — from a GoPro Max, Ricoh Theta, or any other 360
camera — lets you reframe the shot by dragging, save angle keyframes so the
camera follows smoothly, cut clips on a CapCut-style timeline together with
phone video, and export a flat video (9:16 for Reels/Shorts, 16:9, 1:1, or
4:5) in 1080p or 4K. Insta360 `.insv` originals can also be opened: they are
converted to a stitched 360 MP4 first, using the open-source
`insta360-stitch` CLI. And when you want to check how the footage actually
feels in a headset, a built-in local server streams the clip you are editing
straight to a Meta Quest over Wi-Fi — no file transfer, no upload.

## Why I built it

Editing 360 video is awkward in two specific ways, and this app exists to
fix both of them:

1. **Reframing is the hard part.** A 360 clip contains every direction at
   once, so the real work is choosing *where the camera looks, and when*.
   Desktop studio apps bury that behind menus and options. Here the flow is
   three steps: open a file, drag to set the angle, export. Keyframes do the
   smooth camera moves; a small "angle flow" preview draws the dragged path
   as a line, and you can save that path and reuse it on another video.
2. **Checking the result in VR is a hassle.** The usual way is to export a
   file, copy it to the headset, and open it there — slow, and you only
   discover problems after the fact. Orbit 360 Studio runs a local HTTP
   server on your Mac; the Quest opens it in its browser and plays the clip
   you are editing in VR, while you are still editing it.

## What makes it different

- **Camera-agnostic.** It is not tied to one brand. Any equirectangular 360
  MP4 opens directly. Insta360 `.insv`/`.insp` originals are one supported
  input path (converted via `insta360-stitch`), not the whole product.
- **Instant VR preview on Meta Quest.** Start the server from the app,
  scan the QR code (or type the LAN address) in the Quest Browser, tap
  *Enter VR* — the clip you are editing plays in the headset. Nothing is
  uploaded anywhere; the video stays on your local network.
- **Simple by design.** Most Insta360 Studio desktop features, with a much
  simpler flow: drag to reframe, one-click transition presets, project
  saving, batch conversion, 1080p/4K export. The interface is in Korean.

## Features

- **Open anything 360:** equirectangular 360 MP4/MOV directly (GoPro Max,
  Ricoh Theta, and others); Insta360 `.insv`/`.insp` originals converted
  automatically (horizontal leveling and stabilization on by default);
  360 photos (`.insp`, equirectangular images) as well
- **Reframe:** drag to change yaw/pitch, scroll/pinch to zoom, sliders for
  yaw / pitch / FOV / roll, direction presets (front, left, right, back,
  sky, ground, level), projections (normal / fisheye / little planet)
- **Keyframes:** save the angle at any point; playback follows smoothly
  between them (with follow and ease in/out toggles); auto-pan and auto
  zoom-in generators; angle-flow recording ("흐름 저장하기") — save a
  dragged camera path and reuse it on other clips
- **CapCut-style timeline:** 360 clips and phone videos (MP4/MOV) in one
  sequence; trim, split, reorder, delete; one-click transition presets
  (fade, wipe, zoom) between clips
- **Project saving:** timeline, keyframes, and angle flows saved to a
  `.insta360proj` file and reopened later (v1 projects still open)
- **Export:** aspect ratios 9:16 / 16:9 / 1:1 / 4:5, quality 1080p or 4K,
  MP4 output; still frames as PNG
- **Batch conversion:** convert multiple `.insv` files in one go
- **VR preview on Meta Quest:** built-in local server with QR code
  (see below)

## VR streaming — how it works and how to use it

The app embeds a small HTTP server (`src/vr-server.js`, plain Node — no
Electron dependency, unit-tested). It serves exactly two things, on your
local network only:

| Route | What it serves |
|---|---|
| `GET /` | A WebXR viewer page built with A-Frame (`<a-videosphere>`). If the A-Frame CDN cannot be reached, the page says so and falls back to a plain video player. |
| `GET /video.mp4` | The 360 video file you are currently editing, with HTTP Range support (206 Partial Content) so the Quest can seek. |

**To use it:**

1. Open a 360 clip in the app (a 360 MP4, or a converted `.insv`).
2. In the **"VR로 보기 (Meta Quest)"** panel, press **VR 서버 시작**.
   The panel shows the LAN address (e.g. `http://192.168.0.5:8080/`) and a
   QR code for it. If port 8080 is busy, the server tries the next port.
3. Connect your Mac and your Quest to the **same Wi-Fi network**.
4. On the Quest, open the Quest Browser, type the address (or scan the QR
   code with the headset), tap **영상 재생하기**, then tap **Enter VR** at
   the bottom right. Turn your head to look around in 360°.
5. Press **서버 중지** in the app when you are done. The server also stops
   when the app quits.

Notes: the server binds `0.0.0.0` (LAN only) and serves only the one video
file you selected — no directory listing, nothing leaves your network. If
you switch to a different clip while the server is running, the panel tells
you to restart the server so it serves the new clip.

## Tech stack

- **Electron 45** (Mac desktop app; the editor UI is a WebGL 360 viewer
  reused from a web prototype)
- **Node.js 20+** — main process, conversion orchestration, VR server
- **ffmpeg / ffprobe** — media probing and export re-encoding
- **[insta360-stitch](https://github.com/rgryta/insta360-stitch)** (CLI) —
  `.insv`/`.insp` → stitched equirectangular 360 MP4 (with gyro-based
  leveling and stabilization)
- **A-Frame 1.5.0** (CDN) — the WebXR 360 viewer page served to the Quest
- **qrcode** — QR code for the Quest to scan
- **Tests:** Node's built-in `node:test` runner (no test framework
  dependency)

## Install & run (Mac)

### 1. Install the helper tools (once)

```sh
# Homebrew first, if you don't have it: https://brew.sh

# ffmpeg (media probing + export encoding)
brew install ffmpeg

# insta360-stitch (.insv → 360 panorama MP4 conversion)
# Option A: with Rust (recommended)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # only if Rust is missing
cargo install insta360-stitch-cli

# Option B: prebuilt binary from GitHub releases
# https://github.com/rgryta/insta360-stitch/releases
```

Without these tools, 360 MP4 files still open and edit fine — only
`.insv` conversion and ffmpeg-based export re-encoding are unavailable.
The app shows its tool status at the top and tells you what is missing.

### 2. Run the app

```sh
npm install
npm start          # run from source (Node 20+)
npm run dev        # same, with DevTools open
```

Or build a `.app` bundle:

```sh
npm run pack       # .app folders for arm64 + x64 under dist/
npm run dist       # .dmg + .zip
```

### 3. First launch (Gatekeeper)

The app is **unsigned and not notarized** (personal project), so macOS may
block it on first launch. Right-click the app → **Open** → **Open**.
You only need to do this once. The app runs locally and sends no files
anywhere.

## Try it

1. **Open a 360 MP4** (GoPro Max / Theta / any equirectangular file), or
   open an Insta360 `.insv` original (a `VID_..._00_...insv` +
   `VID_..._10_...insv` pair in the same folder) and let it convert.
2. Drag the preview to frame your subject, add a few keyframes
   (**"◆ 현재 각도로 키프레임 추가"**) as the scene changes, and play it
   back to see the camera follow.
3. Add a phone video to the timeline, pick a transition between clips.
4. **Save the project**, then **export** as MP4 (9:16 / 1080p is the
   Reels default).
5. Optional: start the **VR server** and check the clip in your Quest
   before exporting.

> Tip: 8K originals convert slowly (CPU stitching). Start with a short
> 10–30 second clip, and use the "빠르게" (fast) conversion speed for
> previews.

## Screenshots

Screenshots are not included yet — the app was developed and verified on a
Linux VM (headless), so there are no real Mac screenshots to show.

- `docs/screenshots/editor.png` — main editor (viewer, keyframes, timeline)
- `docs/screenshots/vr-panel.png` — the "VR로 보기" panel with QR code
- `docs/screenshots/vr-quest.png` — the clip playing in the Quest Browser / VR

Add the files at those paths and they will render here. Until then, the
descriptions above and the code are the reference.

## Project status — tested, and not yet tested

Honest status, as of v1.1 (2026-12-06):

- **Tested:** 26 unit tests pass (`npm test`), including the VR server
  (viewer page, full and Range video responses, port fallback, stop) and
  project-file compatibility. A headless Electron smoke test launches the
  app with zero console errors. The VR server was verified live with a
  real MP4 file (viewer 200, video 200, Range 206 with correct
  `Content-Range`).
- **Not yet tested on real hardware:**
  - **Meta Quest:** the VR flow (QR scan → Quest Browser → Enter VR) has
    not been tried on a real Quest yet. The server and viewer page are
    verified; the headset step is not.
  - **Real `.insv` files on a Mac:** the `.insv` → MP4 conversion path
    uses `insta360-stitch` and is unit-tested with a fake binary, but it
    has not been run against a real Insta360 X5 `.insv` file on a Mac yet.
  - **Mac packaging** (`.app` for arm64/x64) was built on Linux and has
    not been launched on a Mac yet.

See `TESTLOG.md` for the full test record.

## Roadmap

- **Windows version** — same codebase (Electron), after the Mac version is
  verified on real files
- **Synology NAS Docker converter** — drop `.insv` files on the NAS and
  have them converted overnight (a helper tool, not an editor)
- **Subtitles / music / color grading** — basic support only in v1.1
- **8K performance** — faster stitching/encoding paths

## License

MIT — see [LICENSE](LICENSE).
