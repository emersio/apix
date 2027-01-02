# Apix

Apix is a free image editor for Windows, macOS and Linux, with layers, filters and AI that runs on your own computer.

<picture>
  <source srcset="website/screenshots/apix-dark.png" media="(prefers-color-scheme: dark)">
  <img src="website/screenshots/apix-light.png" width="1440" alt="Apix with a six-layer landscape open: tools on the left, the canvas in the middle, and the Navigate, Layers and History panels on the right.">
</picture>

- On Windows, get it from the [Microsoft Store](https://apps.microsoft.com/detail/9NRCSG04R2SC).
- On Linux, install it with Flatpak:

      flatpak install --user https://emersio.github.io/packages/flatpak/apix.flatpakref

- On a Mac with Apple Silicon and macOS 14 or later, install it with [Homebrew](https://brew.sh). The app isn't
  notarized by Apple, so the cask clears the flag that would make macOS block it:

      brew install --cask emersio/tap/apix

## What it does

- **Layers that stay editable.** Each layer has its own mask, opacity and blend mode, with 15 modes beyond Normal. Layers
  can be locked in place or linked to move together, and text, shapes and frames can still be edited after you save and
  reopen.
- **26 tools.** Select, crop, cut out, heal, clone, liquify, dodge and burn, paint, fill, draw with the pen, add text and
  more.
- **21 adjustments and 37 filters.** Curves, levels, color balance and lookup tables; blurs, sharpening, dehaze, bloom,
  halftone and the rest.
- **52 ready-made effects.** The Effect library previews each one on your own image.
- **On-device AI.** Select a subject, mask it, cut it out, split a photo into subject and background layers, or enlarge
  an image up to 8×.
- **Generative fill, generative expand and the AI prompt.** These work with an image-editing provider you choose, using
  your own key.
- **Open formats.** Projects save as [OpenRaster](https://www.openraster.org) (`.ora`). Finished images save as JPG,
  PNG, WebP or PDF.

### AI models

The on-device tools need a model, which Apix downloads when you ask for it and checks against a fixed hash. You can
remove any of them in Edit → Preferences.

| Model | Used for | Size |
|---|---|---|
| [BiRefNet lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) | Selecting and masking a subject | 115 MB |
| [BiRefNet](https://huggingface.co/onnx-community/BiRefNet-ONNX) | The same, at higher quality | 490 MB |
| [RealPLKSR 2× and 4×](https://huggingface.co/darktable-org/upscale-realplksr-onnx) | Enlarging images | 30 MB each |

Generative fill, generative expand and the AI prompt need a provider with an OpenAI-compatible `/images/edits`
endpoint. Set its address, model and key in Edit → Preferences.

## Development

You need Node.js 22.12 or later, stable Rust, and:

- **Windows:** the Visual Studio Build Tools with the "Desktop development with C++" workload.
- **Linux:** `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev librsvg2-dev libssl-dev xdg-utils`
- **macOS:** the Xcode Command Line Tools. The app needs macOS 14 on Apple Silicon.

```
npm ci
npm run tauri dev
```

The first build downloads ONNX Runtime, which runs the AI models.

### Checks

```
npm run typecheck
npm test
npm run build
node tools/check-contract.mjs
node tools/check-permissions.mjs
node tools/check-notices.mjs
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

`THIRD_PARTY_NOTICES.txt` is regenerated with `node tools/notices.mjs`, which needs
[cargo-about](https://github.com/EmbarkStudios/cargo-about), when `package-lock.json` or `src-tauri/Cargo.lock`
changes; `node tools/check-notices.mjs` fails on a library it neither credits nor lists as not built.

### Packages

- **Windows:** `npm run tauri build` builds the exe, and `tools/package-msix.ps1` packs it into the MSIX for the
  Microsoft Store.
- **Linux:** [flatpak/README.md](flatpak/README.md) covers building, running and linting the Flatpak.
- **macOS:** `npx tauri build --target aarch64-apple-darwin --bundles app` builds the app. GitHub signs it ad hoc,
  and its cask in [emersio/homebrew-tap](https://github.com/emersio/homebrew-tap) installs it.

The pull request that raises the version builds all three, in `windows.yml`, `flatpak.yml` and `macos.yml`, and opens
each one. A version tag then runs `.github/workflows/publish.yml`, which publishes the Flatpak built from the same code
on GitHub Releases, adds the macOS app as `Apix_x.y.z_macos.zip`, and updates the cask. The version lives in
`package.json`, and each release needs a matching `<release>` entry in the Flatpak metainfo.

### Layout

| Folder | Contents |
|---|---|
| `src/` | The editor, in TypeScript: the document and layers at the top level, `tools/`, `ops/` for adjustments and filters, and `ui/` |
| `src-tauri/` | The [Tauri](https://tauri.app) app, in Rust: on-device AI, model downloads, the provider connection and opening images from a URL |
| `website/` | The site at [apixeditor.com](https://apixeditor.com/) |

[ARCHITECTURE.md](ARCHITECTURE.md) maps every module, follows a user action through the code, and names the rules
the code keeps.

## License

Apix is free software, licensed under the GNU General Public License, version 3 or (at your option) any later version.
See [LICENSE](LICENSE). An [additional permission](LICENSE-EXCEPTION.txt) covers the two Microsoft components in the Windows
version.
