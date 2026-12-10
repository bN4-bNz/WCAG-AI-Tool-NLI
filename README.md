# ADA Remediation AI Tool

Desktop workflow for reviewing and preparing accessibility remediations for local files, Moodle courses, and WordPress sites.

## Develop

Requirements: Node.js 20.19+ or 22.12+, Rust stable, Python 3.12+, and the platform prerequisites in the [Tauri guide](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
python -m pip install -r requirements-dev.txt
npx playwright install chromium
npx tauri dev
```

`npx tauri dev` starts the Vite UI and development integration service. For browser-only development, run `npm run dev:full` and open `http://127.0.0.1:1420`. The development service listens only on loopback at port 1421.

Try the included read-only fixtures:

- WordPress: `http://127.0.0.1:1420/test-fixtures/wordpress`
- Moodle: `http://127.0.0.1:1420/test-fixtures/moodle/course.html`

The scanner crawls Moodle `#courseindex` links and WordPress `/sitemap.xml`, checks image alt text and text contrast with axe-core, extracts PDF text with pypdf, and creates review suggestions. Crawls are capped at 30 pages. Automatic publishing is not implemented.

## AI model

In Settings, choose **Download and set up AI** to install a vision-capable Qwen3-VL model and its image projector. The application selects Q4_K_M 2B, 4B, 8B, or 32B based on locally available system memory. Approximate downloads are 1.9 GB, 3.3 GB, 6.2 GB, and 21 GB respectively. The download requires an internet connection and additional free disk space.

The app downloads the model only after the user starts setup. Model files are stored in the operating system's per-user app-data directory, checked against published SHA-256 hashes, and are not added to this repository. Images are sent only to the local llama-server process; suggestions remain drafts for human review.

For development, an existing OpenAI-compatible vision endpoint can be configured with `LLAMA_SERVER_URL` before starting `npm run dev:full`. Use a vision model; a text-only Qwen3 model cannot describe image contents.

## Build installers

The Windows NSIS `.exe` and macOS `.dmg` bundle the local Node integration service, Playwright Chromium, pypdf converter, and a CPU llama-server. Build each installer on its matching OS. The release workflow checks out the pinned llama.cpp source, builds the server, prepares the runtime, and then builds the Tauri installer.

For a local installer build, install the development dependencies above and CMake, then build the pinned llama.cpp runtime and package it:

```powershell
New-Item -ItemType Directory -Force .runtime-build | Out-Null
git clone --branch v1.1.1 --depth 1 --recurse-submodules https://github.com/ggml-org/llama.cpp.git .runtime-build/llama.cpp
cmake -S .runtime-build/llama.cpp -B .runtime-build/llama.cpp/build -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_SERVER=ON -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF
cmake --build .runtime-build/llama.cpp/build --config Release --target llama-server --parallel 2
npm run package:runtime
npx tauri build --bundles nsis
```

Use `--bundles dmg` on macOS. Runtime staging writes only under ignored `src-tauri/runtime/` and `.runtime-build/`; do not commit staged runtimes, local logs, credentials, or downloaded model files. The first AI setup downloads the model into per-user app data rather than the project directory.

The GitHub Actions workflow builds both platforms and attaches unsigned installers to workflow runs. Signing and notarization require the corresponding organization certificates and CI secrets.

## Prototype scope

- Local folder scans include supported images and PDFs. PDF text extraction is a draft; reading order, headings, tables, links, images, and semantics need human review.
- Web scans are read-only and currently focus on missing image alt text and text contrast, not complete WCAG conformance.
- Review, approval safeguards, and DOCX, single-file HTML, and site-package exports are available.
- Moodle/WordPress publishing and persistent authenticated browser sessions are not implemented.

Build artifacts are written under `src-tauri/target/release/bundle/`.
