# Install the VoxelCraft AI bridge next to a Minecraft instance (Windows / PowerShell).
#   <gameDir>\voxelcraft\bridge\{dist,skills,commands,.claude-plugin,.mcp.json,node_modules}
# Needs Node >= 20 and a logged-in harness: Claude Code (`claude auth login`, subscription) or Antigravity CLI (`agy`, set bridge.agent = "agy").
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\install-bridge.ps1 -GameDir "$env:APPDATA\.minecraft" [-Agent agy]
#         (-Agent only picks which login the final doctor check looks at; default claude)
param([Parameter(Mandatory = $true)][string]$GameDir, [string]$Agent = 'claude')
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Dest = Join-Path $GameDir 'voxelcraft\bridge'

Push-Location $Root
try {
    if (-not (Test-Path 'node_modules')) { npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' } }
    npm run build; if ($LASTEXITCODE) { throw 'build failed' }
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null
    foreach ($d in 'dist', 'skills', 'commands', '.claude-plugin') {
        $t = Join-Path $Dest $d
        if (Test-Path $t) { Remove-Item -Recurse -Force $t }
        Copy-Item -Recurse $d $t
    }
    Copy-Item -Force '.mcp.json' (Join-Path $Dest '.mcp.json')
    $pw = node -p "require('./node_modules/playwright-core/package.json').version"
    $pkg = '{ "name": "voxelcraft-bridge", "private": true, "type": "module", "dependencies": { "playwright-core": "' + $pw + '" } }'
    [System.IO.File]::WriteAllText((Join-Path $Dest 'package.json'), $pkg)
} finally { Pop-Location }

Push-Location $Dest
try {
    npm install --omit=dev --no-audit --no-fund --loglevel=error; if ($LASTEXITCODE) { throw 'npm install failed' }
    npx --yes playwright-core install chromium-headless-shell; if ($LASTEXITCODE) { throw 'browser download failed' }
    node dist\cli.js doctor --agent $Agent
} finally { Pop-Location }
Write-Host "Installed to $Dest"
Write-Host "If Node or the harness are not on the game's PATH, set bridge.node / bridge.agentPath in config\voxelcraft-common.toml."
