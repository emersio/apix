# Flatpak

`com.apixeditor.apix.yml` builds Apix as a Flatpak on the GNOME runtime. The app gets a Wayland window (X11 as
a fallback), the GPU, the network, and the system's secret store for the AI provider key. It has no filesystem access:
files come and go through the desktop portals.

The build has no network. ONNX Runtime comes from the same archive `ort` downloads, pinned by hash, and every crate
in `src-tauri/Cargo.lock` and every npm package in `package-lock.json` is listed as a source, in `cargo-sources.json`
and `node-sources.json`. Those files are generated, not committed:

```sh
bash tools/flatpak-cargo-sources.sh
bash tools/flatpak-node-sources.sh
```

Run them again whenever `Cargo.lock` or `package-lock.json` changes. They need `python3` with `pip`. When `ort` is
updated, take the new archive's URL and hash from its `dist.tsv`.

## Build and run

With Flatpak, the Flathub remote and Flathub's builder:

```sh
flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y flathub org.flatpak.Builder
```

From the repository root:

```sh
flatpak run org.flatpak.Builder --force-clean --user --install --install-deps-from=flathub \
  --mirror-screenshots-url=https://dl.flathub.org/media --compose-url-policy=full \
  --repo=repo builddir flatpak/com.apixeditor.apix.yml
flatpak run com.apixeditor.apix
```

In WSL, add `--disable-rofiles-fuse` to the build command.

This builds into `builddir/` and the OSTree repo `repo/`, with its cache in `.flatpak-builder/`. All three are
gitignored and left out of the build's own source copy. Flathub's own `flathub-build` refuses this manifest, because
its source is the folder above it.

To make a bundle like the one on GitHub Releases:

```sh
flatpak build-bundle repo Apix.flatpak com.apixeditor.apix \
  --runtime-repo=https://flathub.org/repo/flathub.flatpakrepo
```

## Lint

```sh
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest flatpak/com.apixeditor.apix.yml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder --exceptions --user-exceptions flatpak/lint-exceptions.json repo repo
```

Both need the GitHub repository and the website's screenshots to be reachable. The one known difference from
Flathub is the source: this manifest builds the checkout it sits in (`type: dir`), which the linter accepts
everywhere except on Flathub's own servers, where it reports `module-apix-source-dir-not-allowed`.

## Distribution

Each release attaches the bundle to its GitHub Release, then starts `publish.yml` in
[emersio/emersio.github.io](https://github.com/emersio/emersio.github.io). That workflow imports the
bundle into the signed repository that Flatpak installs update from (`https://emersio.github.io/packages/flatpak`).
The bundle on its own installs without updates.
