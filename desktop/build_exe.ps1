$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$FrontendDir = Join-Path $RepoRoot "frontend"
$BackendDir = Join-Path $RepoRoot "backend"
$DesktopDir = Join-Path $RepoRoot "desktop"
$DistDir = Join-Path $DesktopDir "dist"
$BuildDir = Join-Path $DesktopDir "build"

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

Write-Host "==> 2. Packaging SkyLink-Sentinel.exe with PyInstaller..."
$IconPath = Join-Path $FrontendDir "src\app\favicon.ico"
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
    "--paths", $BackendDir,
    "--add-data", "$BackendDir;backend",
    "--add-data", "$OutDir;frontend/out",
    "--collect-data", "skyfield",
    "--collect-data", "jplephem",
    "--hidden-import", "uvicorn.logging",
    "--hidden-import", "uvicorn.loops",
    "--hidden-import", "uvicorn.loops.auto",
    "--hidden-import", "uvicorn.protocols",
    "--hidden-import", "uvicorn.protocols.http",
    "--hidden-import", "uvicorn.protocols.http.auto",
    "--hidden-import", "uvicorn.protocols.websockets",
    "--hidden-import", "uvicorn.protocols.websockets.auto",
    "--hidden-import", "uvicorn.lifespan",
    "--hidden-import", "uvicorn.lifespan.on",
    "--hidden-import", "sklearn.ensemble._iforest",
    "--hidden-import", "sklearn.neighbors._kd_tree",
    "--hidden-import", "sklearn.utils._typedefs",
    "--hidden-import", "webview",
    "--exclude-module", "torch",
    "--exclude-module", "torchvision",
    "--exclude-module", "torchaudio",
    "--exclude-module", "tensorflow",
    "--exclude-module", "streamlit",
    "--exclude-module", "matplotlib",
    "--exclude-module", "pandas",
    "--exclude-module", "plotly",
    "--exclude-module", "altair",
    "--exclude-module", "folium",
    "--exclude-module", "langchain",
    "--exclude-module", "langchain_core",
    "--exclude-module", "langgraph",
    "--exclude-module", "langsmith",
    "--exclude-module", "openai",
    "--exclude-module", "litellm",
    "--exclude-module", "huggingface_hub",
    "--exclude-module", "peft",
    "--exclude-module", "accelerate",
    "--exclude-module", "pytest",
    "--exclude-module", "IPython",
    "--exclude-module", "tkinter",
    (Join-Path $DesktopDir "launcher.py")
)

python @PyInstallerArgs

$ExePath = Join-Path $DistDir "SkyLink-Sentinel.exe"
if (-not (Test-Path $ExePath)) {
    throw "Expected executable not found at $ExePath"
}

Write-Host "==> 3. Running headless smoke test against $ExePath..."
$SmokeProc = Start-Process -FilePath $ExePath -ArgumentList "--smoke-test" -Wait -PassThru
if ($SmokeProc.ExitCode -ne 0) {
    throw "Executable smoke test failed with exit code $($SmokeProc.ExitCode)"
}

Write-Host "==> Desktop executable built and verified: $ExePath"
