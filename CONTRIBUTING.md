# Contributing to Orbit 360 Studio

Thanks for your interest! Orbit 360 Studio is an early, personal open-source
project, so contributions, bug reports, and real-world test reports are all
welcome — especially from people editing 360 footage on a Mac or previewing
it on a Meta Quest.

## Ways to help

- **Test on real hardware.** The most valuable reports right now: opening a
  real Insta360 `.insv` file on a Mac, and the Quest VR preview flow
  (QR scan -> Quest Browser -> Enter VR). See the README's project-status
  section for what is not yet verified.
- **Report bugs** with the bug-report issue template. Please include your
  macOS version, camera/file type, and steps to reproduce.
- **Suggest features** with the feature-request template. Check the roadmap
  issues first to avoid duplicates.
- **Send a pull request** for fixes or small improvements.

## Development setup

Requirements: Node.js 20+, plus `ffmpeg` and `insta360-stitch` for the
conversion/export paths (see the README's Install & run section).

```sh
npm install
npm start        # run from source
npm run dev      # same, with DevTools open
npm test         # unit tests (node:test, no framework dependency)
```

## Pull requests

- Keep changes focused; one topic per PR.
- Run `npm test` before submitting and mention the result in the PR.
- Match the existing code style (plain JavaScript, no build step for the
  editor UI).
- Update the README if you change user-visible behavior, and be honest in
  docs about what you did and did not test on real hardware.

## License

By contributing, you agree that your contributions are licensed under the
MIT License (see `LICENSE`).
