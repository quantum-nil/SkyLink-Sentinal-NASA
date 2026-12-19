# Windows Code Signing Policy (SignPath Foundation & Authenticode)

This document describes the code signing policy for **SkyLink Sentinel** (`https://github.com/BijoyRoyxxx/SKYLINK_SENTINEL`), an open-source project licensed under the **MIT License** (`LICENSE`).

## Code Signing Policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

### Project Roles
- **Committers & Reviewers:** Repository maintainers (`BijoyRoyxxx`)
- **Approvers:** Repository maintainers (`BijoyRoyxxx`)

All signed release binaries (`SkyLink-Sentinel.exe`) are built strictly from tagged commits in the public GitHub repository via GitHub Actions (`.github/workflows/release-desktop.yml`). No local developer binaries are submitted for signing.

## Privacy Policy

SkyLink Sentinel runs locally on the user's machine and **does not** collect, transmit, or sell personal telemetry or usage analytics. Outbound network calls are made only to public scientific/operational APIs configured by the user (CelesTrak TLEs, Open-Meteo weather forecasts, RainViewer radar tiles, or the user's own ESP32 hardware IP / optional webhook URL).

## How to Enable Signing in GitHub Actions

### Option A: SignPath Foundation (Free for Open Source)
1. Apply at [https://signpath.org/](https://signpath.org/) using `https://github.com/BijoyRoyxxx/SKYLINK_SENTINEL`.
2. In SignPath, create a project and signing policy (`release-signing`) linked to `.github/workflows/release-desktop.yml`.
3. Add these GitHub Actions secrets (**Repository → Settings → Secrets and variables → Actions**):
   - `SIGNPATH_API_TOKEN`
   - `SIGNPATH_ORG_ID`
   - `SIGNPATH_PROJECT_SLUG` (e.g. `skylink-sentinel`)
   - `SIGNPATH_SIGNING_POLICY_SLUG` (e.g. `release-signing`)
4. Push a new version tag (e.g., `v2.0.2`). The workflow will automatically submit the unsigned artifact to SignPath for signing and publish the signed executable with its SHA-256 checksum.

### Option B: Commercial `.pfx` Certificate (`signtool.exe`)
If you already hold a commercial Authenticode `.pfx` certificate, encode it in PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\codesign.pfx")) | Set-Clipboard
```

Add these GitHub Actions secrets:
- `WINDOWS_PFX_BASE64` — Base64 content of the `.pfx` file
- `WINDOWS_PFX_PASSWORD` — Password for the `.pfx` file

The workflow automatically signs `SkyLink-Sentinel.exe` with `signtool.exe` (`/fd SHA256 /tr http://timestamp.digicert.com /td SHA256`) whenever those secrets are configured.
