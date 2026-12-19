param(
    [switch]$SkipVenv
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$FrontendDir = Join-Path $RepoRoot "frontend"
$BackendDir = Join-Path $RepoRoot "backend"
$DocsDir = Join-Path $RepoRoot "docs"
$EnvExample = Join-Path $RepoRoot ".env.example"
$DesktopDir = Join-Path $RepoRoot "desktop"
$DistDir = Join-Path $DesktopDir "dist"
$BuildDir = Join-Path $DesktopDir "build"
$VenvDir = Join-Path $DesktopDir ".venv"

Write-Host "==> 1. Building Next.js static desktop bundle (frontend/out)..."
Push-Location $FrontendDir
try {
    $env:NEXT_PUBLIC_STATIC_EXPORT = "1"
    $env:NEXT_PUBLIC_API_URL = ""
    if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
        npm ci
    }
    npm run build
}
finally {
    Remove-Item Env:NEXT_PUBLIC_STATIC_EXPORT -ErrorAction SilentlyContinue
    Remove-Item Env:NEXT_PUBLIC_API_URL -ErrorAction SilentlyContinue
    Pop-Location
}

$PythonExe = "python"
if (-not $SkipVenv) {
    Write-Host "==> 2. Preparing clean full-weight Python environment in desktop/.venv..."
    if (-not (Test-Path (Join-Path $VenvDir "Scripts\python.exe"))) {
        python -m venv $VenvDir
    }
    $PythonExe = Join-Path $VenvDir "Scripts\python.exe"
    & $PythonExe -m pip install --upgrade pip
    & $PythonExe -m pip install -r (Join-Path $BackendDir "requirements.txt") pyinstaller pywebview
}

Write-Host "==> 3. Packaging full-weight SkyLink-Sentinel.exe with PyInstaller..."
$IconPath = Join-Path $DesktopDir "skylink.ico"
$VersionFile = Join-Path $DesktopDir "version_info.txt"
$OutDir = Join-Path $FrontendDir "out"

$PyInstallerArgs = @(
    "-m", "PyInstaller",
    "--noconfirm",
    "--clean",
    "--onefile",
    "--windowed",
    "--name", "SkyLink-Sentinel",
    "--distpath", $DistDir,
    "--workpath", $BuildDir,
    "--specpath", $DesktopDir,
    "--icon", $IconPath,
    "--version-file", $VersionFile,
    "--paths", $BackendDir,
    "--add-data", "$BackendDir;backend",
    "--add-data", "$OutDir;frontend/out",
    "--add-data", "$IconPath;desktop",
    "--add-data", "$DocsDir;docs",
    "--add-data", "$EnvExample;.",
    "--collect-all", "skyfield",
    "--collect-all", "jplephem",
    "--collect-all", "sgp4",
    "--collect-all", "sklearn",
    "--collect-all", "scipy",
    "--collect-all", "numpy",
    "--collect-all", "fastapi",
    "--collect-all", "starlette",
    "--collect-all", "uvicorn",
    "--collect-all", "pydantic",
    "--collect-all", "sqlalchemy",
    "--collect-all", "requests",
    "--collect-all", "httpx",
    "--collect-all", "dotenv",
    "--collect-all", "webview",
    (Join-Path $DesktopDir "launcher.py")
)

& $PythonExe @PyInstallerArgs
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller failed with exit code $LASTEXITCODE"
}

$ExePath = Join-Path $DistDir "SkyLink-Sentinel.exe"
if (-not (Test-Path $ExePath)) {
    throw "Expected executable not found at $ExePath"
}

Write-Host "==> 4. Running full headless smoke test against $ExePath..."
$SmokeProc = Start-Process -FilePath $ExePath -ArgumentList "--smoke-test" -Wait -PassThru
if ($SmokeProc.ExitCode -ne 0) {
    throw "Executable smoke test failed with exit code $($SmokeProc.ExitCode)"
}

$SizeMB = [math]::Round((Get-Item $ExePath).Length / 1MB, 2)
Write-Host "==> Full-weight desktop executable built and verified ($SizeMB MB): $ExePath"
