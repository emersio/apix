# Architecture

Apix is a Tauri 2 desktop image editor. It has two halves that ship together in one binary:

- **`src/`**, the TypeScript frontend, built by Vite. It owns the document, its layers and history, every tool,
  filter and adjustment, rendering, and reading and writing image files.
- **`src-tauri/src/`**, the Rust core. It owns the on-device models (download, hash check, inference), the
  connection to the generative provider and its API key, loading an image from a URL, and the files the
  system opens with Apix.

The webview reaches the core through the commands registered in `src-tauri/src/lib.rs`; `main.rs` only calls
`apix_lib::run`. The capability file (`src-tauri/capabilities/default.json`) grants `core:default`, window destroy
and set-fullscreen, printing, the dialog plugin's open and save, and the fs plugin's read-file and write-file. The webview
opens and saves files itself, through those two plugins. `tauri.conf.json` sets no CSP (`"csp": null`). The window
is built in `setup` with clipboard access enabled, and native drag and drop is off, so the page handles drops as
DOM events.

```mermaid
flowchart LR
  subgraph Webview["Webview · src/"]
    UI["ui/* · actions.ts"] --> ED["Editor: doc · history · preview"]
    T["tools/*"] --> ED
    UI --> OD["ui/opDialog"] --> RN["ops/runner"] -->|postMessage| WK["ops/worker"]
    ED --> RD["render.ts"]
    UI --> IO["io.ts · project.ts"]
    UI --> AI["aiFeatures.ts · ai.ts"]
  end
  IO -->|"dialog + fs plugins"| FILES[("image and .ora files")]
  AI -->|invoke| C["lib.rs commands"]
  IO -->|"invoke fetch_url · opened_files"| C
  C --> M["models.rs"] --> HF["huggingface.co"]
  M --> MD[("app data/models/*.onnx")]
  C --> I["infer.rs · ort"] --> MD
  C --> P["provider.rs"] --> PR["provider /images/edits"]
  P --> KS[("Credential Manager · Keychain · Secret portal keyring")]
  C --> N["net.rs"]
  C -. "events: model-progress · upscale-progress" .-> AI
```

## Module map

### Rust core: `src-tauri/src/`

| File | What it owns |
|---|---|
| `main.rs` | Calls `apix_lib::run`, and hides the console window in release builds on Windows. |
| `lib.rs` | Builds the app: the single-instance, fs, dialog and opener plugins, the shared inference sessions, the main window, the command list, and on macOS the menu, whose Quit closes the window so the page asks about unsaved images. It holds `opened_files`, which hands the page the files Apix was opened with (the command-line arguments, those of a later launch, which exits once it has handed them to the running window, or on macOS those Finder sends) after allowing the fs plugin to read them, and `open_feedback`, `open_notices`, `open_privacy` and `open_terms`, which open four fixed apixeditor.com pages in the browser. |
| `models.rs` | The four downloadable models (`mask-standard`, `mask-hq`, `upscale-x2`, `upscale-x4`), each with a Hugging Face URL pinned to a commit, a size and a SHA-256. Status, download into `models/` under the app data folder, and removal. |
| `infer.rs` | ONNX Runtime through `ort`: one environment, with DirectML on Windows and CoreML on macOS, and one cached session per model. `segment` and `upscale` take raw RGBA bodies and return raw bytes. |
| `provider.rs` | The generative provider: `ai_key_set`, `ai_key_clear`, `ai_key_state`, the key's storage, and `ai_edit`, which posts a multipart request to `{base URL}/images/edits`. |
| `net.rs` | `fetch_url`: a GET for http and https URLs only, with a 60 s timeout, returning the body as raw bytes. |

### Frontend: `src/`

| File | What it owns |
|---|---|
| `main.ts` | The entry point. It creates the `Editor`, the `OpRunner` and the 26 tools of the toolbar (two more, for transforming a selection and for distorting, start from the Edit menu or the Arrange options), mounts the UI, routes pointer, wheel, key, paste and drop events, opens the files the system hands over, marks a stroke or pan in progress so tabs cannot switch during it, and asks about every unsaved tab before the window closes. |
| `editor.ts` | `Editor`: the open tabs and the active one, the active tab's `Doc`, `History` and view as live fields, the active tool, the colors, the live `preview`, and change, render and tab listeners. A `Tab` keeps its own document, history, view, saved position and mask target; switching copies the live fields out to the old tab and in from the new one. `isDirty` compares a tab's current command with the one last saved; a duplicate never matches. `deliver` runs a late result on the history of the tab it started in. |
| `doc.ts` | The data model. A `Layer` has a canvas, an optional mask canvas, an offset, a lock that holds the offset, a link number shared with the layers that move with it, opacity, visibility, one of 16 blend modes and optional vector content. Also frames (size plus layer offsets) and canvas helpers. |
| `history.ts`, `commands.ts` | `History`, a linear stack of `Command`s (`label`, `undo`, `redo`) capped at 100 entries, which remembers the last entry it dropped so an edited document never reads as unchanged, and the command builders: pixel edits (before and after `ImageData` for a rect), layer add, delete, reorder, move and properties, frame, selection and canvas changes, and `compound`. A selection is kept run-length encoded in its command. |
| `compose.ts`, `render.ts` | Drawing one layer with its opacity, blend mode, mask and an optional preview; flattening; and the viewport renderer, which redraws on the next animation frame and adds the selection outline and the tool's overlay. |
| `layers.ts`, `image.ts`, `masks.ts`, `edit.ts` | Duplicate, delete, link, merge and flatten; document rotate, flip, resize, canvas size, crop, trim and background; layer masks; and the in-app clipboard, fill, stroke and layer rotation. |
| `picked.ts`, `box.ts`, `arrange.ts`, `origin.ts`, `snap.ts` | Arranging layers: which layers are picked, linked or under a point; the transform box; rendering a layer into a new box; the pixels a transformed layer came from, so repeated transforms do not lose detail until the layer is edited; and snapping with its guides. |
| `magnetic.ts` | The magnetic lasso: finds the edge near the pointer and the cheapest path along it. |
| `selection.ts`, `transform.ts`, `geometry.ts`, `view.ts` | Selection masks (combine modes, magic wand, soft and hard edges, marching-ant edges, run-length encoding), mask geometry, the distance transform and homographies, rects, and view math. |
| `vector.ts`, `textEffects.ts`, `shapes.ts` | Text, shape and frame layers: their content, layout and `renderVector`, and `upgradeVector`, which fills in the fields a project from an older version lacks; curved text, rings and warps; and the library of drawn shapes. |
| `retouch.ts`, `inpaint.ts`, `inpaintWorker.ts`, `cutout.ts` | Heal, liquify and disperse math; a multi-scale PatchMatch fill, run in a worker of its own per call; and the cutout tool's mask math. |
| `focus.ts`, `particles.ts` | How sharp each point stays in the Focus tool, and the eight particle shapes that disperse, shaped blur and bokeh lights share. |
| `brush.ts`, `color.ts`, `gradient.ts` | The brush every painting and retouching tool shares (size, softness, step, angle, roundness, hard tip), with its stamp, dab spacing, mirroring and scatter; HSB, hex and matching colors; and gradient stops, presets and fills for text and shapes. |
| `actions.ts` | Every menu action with its shortcuts and enabled test, and the menus and their submenus: File, Edit, Image, Layer, Select, Adjustment, Filter, View and Help. |
| `keys.ts` | How shortcuts are named (as written on Windows and Linux, and as ⌘, ⌥, ⇧ and ⌃ on a Mac), which action a key runs when several share it (the first one enabled), and the brush size keys. |
| `io.ts` | Open (one tab per file), open as layer, open a URL, save behind a progress dialog, quick PNG export, print, picking a `.cube` LUT, the files the system opened with Apix, and closing tabs after asking about each unsaved one. |
| `clone.ts` | Copies of a layer and of a whole document, sharing no canvas with the original, for Duplicate and for dragging a layer to another tab. |
| `project.ts`, `ora.ts`, `zip.ts`, `pdf.ts` | Save formats: the OpenRaster project, its `stack.xml`, a zip writer (stored entries) and reader (stored and deflated), and a one-image PDF. |
| `ai.ts`, `aiFeatures.ts`, `aiGeometry.ts` | The webview side of the AI commands (model status and download, `subjectMask`, `upscaleCanvas`, `generativeEdit`, provider settings in `localStorage`), the features built on them, and their sizing math. |
| `ops/types.ts` | `Op` (id, label, params, `run(img, params)`) and its parameter kinds: range, select, choice, switch, color, gradient, curves, levels, LUT and effects. A parameter can depend on the others through `show`. |
| `ops/adjustments.ts`, `ops/filters.ts`, `ops/effects.ts` | 21 adjustments, 37 filters and the color recipes of the Effect library in their groups; `actions.ts` places them in the menus by label. Lens blur is defined beside them and run only by the Focus / Bokeh tool. |
| `ops/registry.ts`, `ops/runner.ts`, `ops/worker.ts` | `opsById`; `OpRunner`, which owns the op worker and matches replies by sequence number, and `PreviewSession`; and the worker, which holds the source image and selection mask and runs an op on a copy. |
| `ops/img.ts`, `ops/curves.ts` | Pixel helpers (histogram, blur, color conversion, blending through a mask), curves, `.cube` parsing and 3D LUT lookup. |
| `tools/tool.ts`, `tools/*.ts` | The `Tool` interface (pointer handlers, overlay, options, activate, deactivate, reset on a tab switch, keys) and the tools: arrange, marquee, lasso, wand, crop, cutout, the retouch tools, focus, disperse, pen, brush, eraser, bucket, gradient, frame, shape, text, picker, zoom, hand and the selection transform, with shared dab, stroke and box handle code. |
| `ui/menubar.ts`, `ui/toolbar.ts`, `ui/dock.ts`, `ui/panels.ts` | The menu bar and its submenus, toolbar with tooltips and options bar, panel docking (floating panels, quicklink bar with Save, preview mode), and the layers, history and navigate panels, with `ui/layerFlyout.ts` for the active layer's name, blend mode, opacity, lock, visibility and merges, and `ui/panelMath.ts` for the preview size and the history icons. The layers panel starts a layer drag from a row. |
| `ui/theme.ts`, `ui/canvasBars.ts` | The four workspace shades, sixteen accent colors and the transparency checkerboard, kept in `localStorage`; and what lies over the canvas: scrollbars, the size and zoom strip, and messages. |
| `ui/tabbar.ts`, `ui/popupMenu.ts`, `ui/canvasMenu.ts`, `ui/layerDrag.ts` | The tab bar, shown from two open images (switching, reordering, closing, its right-click menu, the list of all tabs, and file drops), a menu shown at a point, the canvas right-click menu, and dragging a layer onto another tab's canvas. |
| `ui/dialogFrame.ts`, `ui/dots.ts` | The frame every dialog uses: title bar to drag it by, close button, Escape, footer, and a low placement without dimming for dialogs that change the image; and the round color choices for channels and hue ranges. |
| `ui/opDialog.ts`, `ui/paramControls.ts`, `ui/curveEditor.ts`, `ui/levelsEditor.ts`, `ui/effectGallery.ts` | The dialog for an op, with Compare, Preview and Reset, and controls built from its params: the curve and levels editors with their histograms, and the effect tiles, drawn from the image itself. |
| `ui/aiDialogs.ts`, `ui/preferences.ts`, `prefs.ts` | The AI dialogs, with one prompt dialog for a selection or the whole image, and Smart resize with its preview; Preferences in three tabs: editor, theme, and AI (the provider's base URL, model and key, and downloading and removing models); and the editor preferences, kept in `localStorage`. |
| `ui/brushPicker.ts`, `ui/colorPicker.ts`, `ui/gradientEditor.ts`, `ui/fillPicker.ts` | The brush pop-out, the color dialog and the swatches that open it, the gradient ramp with its presets, and the color-or-gradient dialog for text and shapes. Recent colors are kept in `localStorage`. |
| Other `ui/*.ts` | New document, URL and drop dialogs, save options and the unsaved prompt, size dialogs, fill and stroke dialogs, shortcuts, license, vector controls with the font and shape pickers, and shared controls and icons. |

### Around them

| Path | What it is |
|---|---|
| `tools/check-contract.mjs` | Checks that every invoked command is registered, every registered command is a `#[tauri::command]`, invoke argument keys match the parameters, and emitted events match listened ones. |
| `tools/check-permissions.mjs` | Checks that every Tauri plugin and window API the page imports runs only commands the capabilities allow. It reads `src-tauri/gen/schemas`, so it runs after a build. |
| `tools/notices.mjs`, `tools/notices-extra.mjs`, `tools/check-notices.mjs`, `src-tauri/about.toml` | `THIRD_PARTY_NOTICES.txt`: generated with cargo-about from `Cargo.lock` and from the shipped packages in `package-lock.json`, plus the WebView2 loader, the Rust standard library, and ONNX Runtime with protobuf's utf8_range, DirectX-Headers and DirectML. The check fails when either lockfile holds a library it neither credits nor lists as not built. |
| `.github/workflows/ci.yml` | The tests. On every pull request, `check` runs the contract and notices checks, `cargo fmt --check`, the typecheck and `npm test`. `test-linux` and `test-windows` build the page and run `cargo test` on a pull request that changes the version or comes from outside the project, such as Dependabot's, and when started by hand; `test-linux` also runs the permissions check. `test-macos` runs only when the version changes or when started by hand. |
| `.github/workflows/windows.yml` | On release pull requests, which add a `<release>` entry to the Flatpak metainfo, and when started by hand: builds the Windows exe and packages it as an MSIX (kept as a run artifact), then opens the app from the MSIX and checks that it stays open. |
| `.github/workflows/macos.yml` | On release pull requests and when started by hand: builds the Apple Silicon app and checks its architecture, minimum macOS version and icon. The app is signed ad hoc on Linux with rcodesign, then checked, installed through its Homebrew cask and opened on macOS. |
| `.github/workflows/publish.yml` | On `v*` tags: checks the tag against `package.json`, finds the pull request runs that built the same tree, through `tools/find-run.sh`, and creates the GitHub Release with their Flatpak bundle. It refuses when the Flatpak or the MSIX is missing. It then starts `publish.yml` in the repository named by `PACKAGES_REPO`. A job of its own adds the macOS zip, then starts `bump.yml` in `emersio/homebrew-tap`, which points the Homebrew cask at it. |
| `.github/workflows/flatpak.yml` | On release pull requests, on others that change the Flatpak's own files, and when started by hand: checks that the metainfo has an entry for the version, generates the offline sources, lints and builds the bundle in Flathub's CI image, then installs it and checks that it stays open. |
| `tools/package-msix.ps1`, `Package.appxmanifest`, `Assets/` | Microsoft Store packaging: an unsigned MSIX from the release build. `tauri.windows.conf.json` turns off Tauri's own bundling on Windows. |
| `flatpak/`, `tools/flatpak-cargo-sources.sh`, `tools/flatpak-node-sources.sh` | The Flatpak: its manifest (GNOME runtime; Wayland with X11 fallback, the GPU and the network), desktop file, metainfo and lint exceptions, and the scripts that list every crate and npm package as a source for the offline build. ONNX Runtime comes from an archive pinned by hash. The app identifier is `com.apixeditor`, and the Flatpak ID `com.apixeditor.apix`. |
| `website/` | The website (home, privacy, terms and feedback pages), deployed to GitHub Pages by `pages.yml`, which adds `THIRD_PARTY_NOTICES.txt`. |

## From an action to history

**A filter or adjustment.** Each op in the Adjustment and Filter menus calls `runOp` in `ui/opDialog.ts`:

1. `editor.pixelLayer` refuses a text, shape or frame layer. The selection, if any, is cropped to the layer's
   space; a selection that misses the layer stops here.
2. The layer's pixels are kept as `before`, and a copy goes to the worker with the mask (`OpRunner.load`, which
   transfers the buffers).
3. An op without params runs once and is committed. Otherwise a dialog opens with controls built from the op's
   params. Each change calls `PreviewSession.update`, which keeps one run in flight and then runs the latest params.
4. The worker runs the op on a copy of its source and blends the result back through the mask, so only selected
   pixels change. It transfers the result back, tagged with the request's sequence number.
5. While the dialog is open, `editor.preview` draws the result in place of the layer. Nothing in the document has
   changed yet; Cancel only clears the preview.
6. Apply waits for `settled()`, which returns a result only for the latest params, then calls
   `editor.exec(pixelEdit(...))` with the layer's before and after pixels.

`History.exec` applies the command and records it: it drops the redo tail and the oldest entry past 100. Its
`onChange` refits the view if the document size changed, notifies listeners, and requests a render on the next
animation frame. Tools that paint live, such as the brush, draw into a scratch canvas shown through
`editor.preview`, apply the stroke on pointer up, and `record` a pixel edit that is already applied.

**Projects and exports.** Save asks for a format (JPEG, PNG, WebP, PDF or OpenRaster), then a path through the
dialog plugin, and writes the bytes with the fs plugin.

- **OpenRaster** (`saveProject`) is a zip of stored entries: `mimetype` first, then `stack.xml`, each layer as
  `data/layerN.png`, its mask as `-mask.png` and its vector content as `.json` (a frame's image as `-frame.png`),
  then `mergedimage.png` and a thumbnail at most 256 pixels on a side. `stack.xml` lists the top layer first; a
  masked layer is an isolated stack whose top layer is the mask with `svg:dst-in`. Vector content and the canvas
  background are `apix:` attributes.
- **Opening** a `.ora` reads stored and deflated entries, and walks nested stacks from other applications into
  plain layers, multiplying their opacity and visibility down. Other images open as one `Background` layer, or are
  added as a centered layer.
- **Image formats** flatten the visible layers. JPEG and PDF, and PNG or WebP without transparency, are flattened
  onto white; JPEG, PNG and WebP can be resized. The PDF is one page holding the image, deflated with
  `CompressionStream`. Quick export writes the flattened image or the active layer as PNG.

## Events

These go from the core to the webview. `tools/check-contract.mjs` checks that every emitted event is listened to.

| Event | Emitted by | Payload |
|---|---|---|
| `model-progress` | `models::model_download` | `{ id, received, total }`, about every MiB and at the end. |
| `upscale-progress` | `infer::upscale` | `{ done, total }` tiles. |
| `open-files` | `lib.rs`, when a later launch hands its files to the running window, or on macOS when Finder opens images with Apix (`RunEvent::Opened`) | None. The page then takes the waiting paths with `opened_files`. |

`ai.ts` listens to the first two only for the length of its call, and `main.ts` to `open-files` throughout. The page also uses the window's close request to ask
about every unsaved tab.

## On-device and generative AI

**Models.** `models.rs` lists four ONNX models by fixed URL, size and SHA-256. A download streams to
`<id>.onnx.part` while hashing, deletes the partial file on any error or hash mismatch, and renames it into place
only when the hash matches. A feature that needs a missing model asks first, naming the models and their total size.

**Inference.** `infer.rs` builds one ONNX Runtime environment, with DirectML on Windows and CoreML on macOS; no
execution provider is added on Linux. Sessions are cached per model, and `model_remove` drops a model's session
before deleting its file. Inputs are converted to float16 when the model asks for it.

| Command | Webview side | What the core does |
|---|---|---|
| `segment` | `subjectMask` scales the layer to 1024 × 1024 and scales the mask back to the layer. | Uses `mask-hq` when it is downloaded, otherwise `mask-standard`; normalizes with ImageNet mean and std; returns a sigmoid mask as 0–255 bytes. |
| `upscale` | `upscaleCanvas` sends RGBA with `x-width`, `x-height` and `x-factor` headers and takes alpha from a smooth upscale of the source. | Runs 512-pixel tiles for 2x and 256-pixel tiles for 4x, each with a 16-pixel reflected overlap, and emits `upscale-progress` per tile. |

Select subject, AI Auto Mask and AI extract layers use `segment`; extract layers fills the hole left by the subject
with the PatchMatch fill. AI super scale uses `upscale` for 2x and 4x, chains 4x then 2x for 8x, and scales a 4x
result down for 3x; the result is limited to 25 megapixels.

**Generative provider.** AI Generative fill and AI generative expand call `ai_edit`. The base URL and model live in
`localStorage`; the key lives in the core. The body is the image PNG followed by the mask PNG, split by the
`x-image-length` header; the base URL, model and prompt travel as percent-encoded headers. The core reads the key
and posts `image[]`, `mask`, `prompt`, `model`, `size` and `n=1` with a bearer token, and returns the image from
`b64_json` or by fetching `url`. Sizes are 1024 × 1024, 1536 × 1024 or 1024 × 1536, whichever is nearest the
region's aspect. The mask is transparent where the provider may paint: the selection grown by 8 pixels for fill,
and everything but the old canvas inset by 8 pixels for expand.

| Platform | Where `ai_key_set` keeps the key |
|---|---|
| Windows, macOS | Credential Manager or the Keychain through `keyring`, service `com.apixeditor`, user `ai-provider`. |
| Linux | oo7's file keyring, unlocked with the secret the Secret portal returns. |
| Either, when that fails | Process memory until Apix quits; `ai_key_state` reports `session`. |

## Invariants

| Name | Rule | Enforced in |
|---|---|---|
| **KEY-STAYS-IN-CORE** | No command returns the API key. The webview sets and clears it and sees only `saved`, `session` or `none`; `ai_edit` reads it in Rust. | `provider.rs` |
| **MODELS-PINNED** | Only the four listed models can be fetched, from commit-pinned URLs. A file enters the model folder only after its SHA-256 matches, and its path comes from the model table, never from the webview. | `models::MODELS`, `models::fetch`, `models::path` |
| **NETWORK-IN-CORE** | The frontend source makes no `fetch` or `XMLHttpRequest` call. Network access is the model download, the provider request and `fetch_url`, which accepts only http and https. | `net.rs`, `models.rs`, `provider.rs` |
| **EDITS-ARE-COMMANDS** | A committed filter, adjustment, stroke or AI result enters the document as a `Command` in `History`, so it can be undone. | `History.exec`, `History.record` |
| **LATEST-PARAMS-APPLY** | Apply commits a preview only if it was computed from the latest parameters. | `PreviewSession.settled`, `runOp` |
| **SELECTION-BOUNDS-OPS** | An op changes pixels only inside the selection, weighted by the selection mask. | `ops/worker.ts`, `blendThroughMask` |
| **PIXELS-ON-IMAGE-LAYERS** | Ops and pixel AI features refuse text, shape and frame layers until they are rasterized. | `Editor.pixelLayer` |
| **ONLY-ORA-SAVES** | Only an OpenRaster save marks the document saved; other formats leave it dirty. Save in the unsaved-changes prompt always writes an OpenRaster project. | `io.ts` `saveDocument`, `confirmClose` |
| **STATE-STAYS-WITH-TAB** | Only the Editor's copy-out and copy-in move a tab's view, saved position and mask target between the tab and the live fields; a switch clears the preview, pointer and selection offset. | `Editor.copyOut`, `Editor.copyIn` |
| **RESULTS-GO-HOME** | Work that waits remembers its tab and delivers its result to that tab's history, or stops if the tab is no longer active or was closed. | `Editor.deliver`, `io.ts` `importBlob`, `runOp`, the frame, focus and AI features |
| **STALE-FILLS-DROPPED** | A heal-object fill, which runs in a worker, is discarded if the layer's canvas was replaced or the history position changed while it ran. | `tools/retouchTools.ts` `healObject` |

## Testing

- **`npm test`** runs vitest over `tests/`: history, view, geometry, document frames, selection, transforms,
  vector layout, cutout, retouch, inpaint, AI sizing, zip, OpenRaster and PDF. `tests/ops/ops.test.ts` asserts 21
  adjustments and 37 filters with unique ids, runs every op with default params, and checks known values.
  `npm run typecheck` checks `src/` and `tests/`.
- **`cargo test`** covers the provider request against a local fake server (multipart fields, bearer key, error
  message), percent decoding, `fetch_url` (body, failed status, refused schemes), and the upscale tiling and
  reflection.
- **`real_models_run`** in `infer.rs` is `#[ignore]`: it downloads `mask-standard`, `upscale-x2` and `upscale-x4`
  into `com.apixeditor/models` under the folder `APPDATA` names, when missing, then checks a segmentation and both
  upscalers on synthetic images. Run it with `cargo test -- --ignored real_models_run`.
- **`tools/check-contract.mjs`** and **`tools/check-permissions.mjs`** check that both sides stay wired and that
  the page uses only what the capabilities allow; **`tools/check-notices.mjs`** checks the notices.
