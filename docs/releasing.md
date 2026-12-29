# Releasing

Product version is **0.9.5** (`package.json`, `apps/desktop`, `apps/web`, `apps/mobile`).

Store listings, code signing, and Apple/Google accounts stay on your machine — they are not in this repository.

## Version

Root, desktop, web, and mobile package versions should match the Git tag (`vX.Y.Z`).

## Web

The web app is a static export. Build it with `pnpm build:web`. The files land in `apps/web/out`. This repository does not publish that build.

## Desktop binaries

```sh
pnpm dist
```

electron-builder targets:

- Windows: NSIS `.exe` (build on Windows for a production installer)
- macOS: `.dmg` (build on macOS; notarize for distribution)
- Linux: `.pacman` for Arch / Omarchy (`pnpm dist -- --linux pacman` from Linux). The package installs `mdword.desktop` (`Exec=/opt/MDWord/MDWord %F`), the `mdword` launcher, Markdown MIME globs, a scalable `MDWord.svg`, and licenses under `/usr/share/licenses/mdword`. `mdword --help` and `mdword --version` print to the terminal and exit. A packaged launch leaves that system entry in place and removes an earlier user copy that MDWord wrote, so the launcher keeps one MDWord entry. A desktop entry the user edited is left alone. Install with `sudo pacman -U ./MDWord-X.Y.Z.pacman`. Building it needs `bsdtar` (`libarchive-tools` on Ubuntu) and `zstd`. Local `pnpm dist -- --linux` can still emit AppImage and deb from `electron-builder.yml`. On Omarchy the desktop entry keeps `Icon=MDWord`. The pacman install and upgrade copy `MDWord.svg.tpl` into the user's Papercraft and Arcade icon sets, replace a template MDWord wrote earlier when the drawing changes, and redraw the set, so the launcher picks up the new icon before the app is opened. The app does the same on launch and removes the hicolor copies it wrote earlier. A template or hicolor icon the user already replaced is left alone. The window chrome reads the active theme's `colors.toml` (`~/.local/state/omarchy/current/theme/colors.toml`, or `~/.config/omarchy/current/theme/colors.toml` on Omarchy 3) and redraws when the theme changes. A theme switch replaces that directory, so the watcher attaches again to the new palette. On Omarchy the chrome also uses the fontconfig `monospace` family from `omarchy font set`, and its text size follows `[font] base-size` in `~/.config/omarchy/shell.toml` (`omarchy display text size`). On Hyprland the chrome corners follow `decoration:rounding` and update when the compositor reloads its config. On Linux, Open, Save, and folder dialogs stay attached to the MDWord window (Electron uses the desktop file-chooser portal when the session provides a compatible `xdg-desktop-portal`, and falls back to GTK otherwise). The document page stays paper, so print and PDF keep the document's own ink and type.

The tag release runs the Playwright suite, builds the Linux packages (`.pacman`, `.deb`, `.AppImage`, `.rpm`) and Windows NSIS installer, generates `SHA256SUMS.txt`, and attaches every artifact to the GitHub Release. Pull requests and `main` run tests, typecheck, and the web build.

## Mobile (Play / App Store)

```sh
pnpm mobile:sync
pnpm mobile:android   # Android Studio → signed AAB
pnpm mobile:ios       # Xcode on macOS → Archive
```

App ID: `app.mdword.mobile`. See `apps/mobile/README.md`.

## Code signing

Not required to build. For production distribution:

- **Windows:** Authenticode (`CSC_LINK`, `CSC_KEY_PASSWORD`)
- **macOS:** Developer ID + notarization (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`)
- **Linux:** optional GPG for the pacman package
- **Android:** Play upload keystore
- **iOS:** Apple Distribution certificate via Xcode

## Auto-update

Desktop builds update from **GitHub Releases** (`gbordiga/MDWord`). The publish
provider lives in `apps/desktop/electron-builder.yml`, so every desktop build
embeds `resources/app-update.yml` and the release directory gets `latest.yml` /
`latest-linux.yml` plus `.blockmap` files.

- Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`. It first fails if
  the tag does not match `package.json`, then runs the unit tests and typecheck,
  then builds with
  `pnpm --filter @mdword/desktop dist:publish -- --linux pacman deb AppImage rpm` (Linux, needs `libarchive-tools`, `zstd`, and `rpm`) or `-- --win` (Windows) and uploads the
  installers **and** the update metadata to the GitHub Release using
  `secrets.GITHUB_TOKEN`.
- The **`checksums` job** downloads every release asset, generates `SHA256SUMS.txt`, and uploads it to the release.
- The **`windows` job publishes the NSIS installer from `windows-latest`**:
  `MDWord-Setup-X.Y.Z.exe`, its `.blockmap` and `latest.yml`.
- The final `verify-release` job runs `node scripts/verify-release.mjs <tag>` and
  fails the release when any of these (`exe`, `.blockmap`, `pacman`, `deb`, `AppImage`, `rpm`, `SHA256SUMS.txt`, `latest.yml`, `latest-linux.yml`) is missing, when `latest.yml` /
  `latest-linux.yml` do not point at the tag's version, or when
  `latest-linux.yml` does not name `MDWord-X.Y.Z.pacman`. Run the same script
  locally after a release to check it yourself.
- Installed apps check silently about 8 seconds after launch, download in the
  background and show a banner with **Restart to update**. The update also
  installs on the next normal quit (`autoInstallOnAppQuit`). **File → Updates**
  checks on demand; a failed manual check offers *Try again*.
- Linux: if a pacman sync repository owns the running executable, MDWord does not
  check GitHub Releases and **File → Updates** stays hidden. Update that install
  with pacman. A GitHub `.pacman` installed with `pacman -U` is a local package,
  so **File → Updates** stays available and the app still checks GitHub Releases.
  An AppImage still checks GitHub Releases. `latest-linux.yml` must name
  `MDWord-X.Y.Z.pacman` so a release still publishes the package file.
- Windows: unsigned NSIS builds can update, but SmartScreen warns on first
  install. Add Authenticode (`CSC_LINK`, `CSC_KEY_PASSWORD`) for a clean prompt.
- macOS: Squirrel.Mac refuses unsigned updates. Build from a Mac with a
  Developer ID certificate and notarization, then
  `pnpm --filter @mdword/desktop dist:publish -- --mac` so `latest-mac.yml` lands
  on the same release.

`pnpm dist` (`--publish never`) stays local: it writes the installer and the
update metadata but never uploads anything.

### Checking a release updates correctly

```sh
node scripts/verify-release.mjs v0.1.11   # CI runs this after every tag
```

It fails when an installer, its `.blockmap` or `latest*.yml` is missing, or when
the metadata points at another version. To test the client side without
installing, electron-updater can be pointed at the real release from a scratch
Electron app with `forceDevUpdateConfig = true` and a `dev-app-update.yml`
(`provider: github`, `owner`, `repo`); a successful run prints the tag, the
installer name and its sha512.

### When the app says "Could not check for updates"

The banner carries a short reason (`HTTP 403`, `DNS lookup failed`,
`network unavailable`, `certificate rejected`, `release metadata missing`, ...).
Details and electron-updater's own log are written to:

- Windows: `%APPDATA%\mdword\logs\updater.log`
- macOS: `~/Library/Application Support/mdword/logs/updater.log`
- Linux: `~/.config/MDWord/logs/updater.log`

`Command palette -> Copy diagnostics` includes the tail of that file. A failed
check is retried once after 2.5 s, so a transient network error does not need a
second click. Common causes, in order: a proxy or firewall blocking `github.com`
and `release-assets.githubusercontent.com`, TLS interception on a corporate
network, or being offline.

## Checklist

1. `pnpm test` and `pnpm typecheck` pass
2. Round-trip fixtures pass
3. Manual Definition of Done (`docs/product.md`)
4. Bump the version everywhere (`package.json`, `apps/*/package.json`,
   `packages/shared/src/constants.ts`, `next.config.ts` fallback)
5. Tag `vX.Y.Z` and push the tag — the release workflow runs Playwright, then
   publishes the desktop installers and the update metadata to the GitHub Release
6. Check the release: `MDWord-Setup-X.Y.Z.exe`, `.blockmap`, `MDWord-X.Y.Z.pacman`, `.deb`, `.AppImage`, `.rpm`, `SHA256SUMS.txt`, `latest.yml`, and `latest-linux.yml` must be attached, and `latest-linux.yml` must name `MDWord-X.Y.Z.pacman`, otherwise installed apps cannot update
7. Attach the signed macOS build and (optionally) re-run the Windows
   build with a certificate
8. Submit signed AAB / IPA from your machines
