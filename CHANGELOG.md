# Changelog

## v1.1.0 — 2026-12-06

First public release of Orbit 360 Studio: a camera-agnostic 360-degree
video editor for Mac with instant VR preview on Meta Quest.

### Included

- Open any equirectangular 360 MP4/MOV (GoPro Max, Ricoh Theta, and others)
  directly; Insta360 `.insv`/`.insp` originals are converted to stitched
  360 MP4 via the open-source `insta360-stitch` CLI (leveling and
  stabilization on by default); 360 photos supported too.
- Reframe by dragging (yaw/pitch), scroll/pinch zoom, FOV/roll sliders,
  direction presets, and normal / fisheye / little-planet projections.
- Angle keyframes with smooth follow and ease in/out, auto-pan and
  auto zoom-in generators, and reusable angle-flow paths.
- CapCut-style timeline mixing 360 clips and phone video: trim, split,
  reorder, delete, and one-click transition presets (fade, wipe, zoom).
- Project saving to `.insta360proj` (v1 projects still open).
- Export 9:16 / 16:9 / 1:1 / 4:5 in 1080p or 4K MP4; still frames as PNG.
- Batch conversion of multiple `.insv` files.
- Built-in local VR server: stream the clip being edited to a Meta Quest
  over Wi-Fi (QR code, WebXR viewer, HTTP Range seeking). Local network
  only; nothing is uploaded.

### Tested

- 26 unit tests pass (`npm test`), including the VR server (viewer page,
  full and Range video responses, port fallback, stop) and project-file
  compatibility.
- Headless Electron smoke test launches with zero console errors.
- VR server verified live with a real MP4 file (viewer 200, video 200,
  Range 206 with correct `Content-Range`). See `TESTLOG.md`.

### Not yet tested on real hardware (honest status)

- **Meta Quest:** the QR scan -> Quest Browser -> Enter VR flow has not
  been tried on a real Quest yet.
- **Real `.insv` on a Mac:** conversion is unit-tested with a fake binary;
  it has not run against a real Insta360 X5 `.insv` file on a Mac yet.
- **Mac packaging:** `.app` bundles (arm64/x64) were built on Linux and
  have not been launched on a Mac yet. The app is unsigned/not notarized.

### Roadmap

Tracked as issues: Windows version, Synology NAS Docker converter,
subtitles/music/color grading, and 8K performance.
