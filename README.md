# ADA Remediation AI Tool

Desktop application starter for reviewing and remediating accessibility issues in local content, Moodle courses, and WordPress sites.

## Stack

- Tauri 2 desktop shell (Rust)
- React, TypeScript, and Vite
- Tailwind CSS and shadcn/ui-style components
- Tauri dialog plugin for selecting local inputs

## Requirements

- Node.js 20.19+ or 22.12+
- Rust stable and the platform build prerequisites in the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/)

## Develop

```powershell
npm install
npx tauri dev
```

For browser-only UI work, use `npm run dev`.

## Build installers

Tauri bundles for the host operating system. Build each installer on its matching OS:

```powershell
# Windows: produces an NSIS setup .exe
npx tauri build --bundles nsis
```

```bash
# macOS: produces a .dmg
npx tauri build --bundles dmg
```

The GitHub Actions workflow builds both artifacts on their respective hosted runners and attaches them to workflow runs. For signed distribution, configure Apple Developer ID certificate/notarization secrets for macOS and the NCSU code-signing certificate for Windows in the CI environment. Signing credentials are intentionally not stored in this repository.

## Current scope

This repository is the cross-platform application foundation and guided workflow UI. Input registration and per-input settings are available; the following runtime integrations still need implementation before a scan or remediation can run:

- Local recursive image/PDF discovery and persisted session assets
- Moodle course-index traversal and WordPress sitemap crawling with Playwright
- axe-core scanning, accessible image alt-text generation, and WCAG contrast analysis
- PyMuPDF PDF-to-HTML conversion and llama-server/model lifecycle management
- DOCX, single-file HTML, and site-package exporters
- Authenticated Moodle and WordPress content updates

The UI calls these out as pending integrations instead of returning sample scan results. Add platform-specific binaries under `src-tauri/binaries/` and configure Tauri `bundle.externalBin` when the sidecar builds are ready. Tauri sidecar executable names must include the target Rust triple; Windows executables use the `.exe` suffix. Keep Playwright/Chromium and AI models as explicit post-install downloads with user-visible size, license, and storage controls rather than silently bundling large assets.

## Installer output

Build artifacts are written under `src-tauri/target/release/bundle/`. The Windows `nsis` bundle is an `.exe` installer; the macOS `dmg` bundle is a disk image.
