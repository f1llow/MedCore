$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function New-MedCoreSecret {
    $bytes = New-Object byte[] 48
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
        return [BitConverter]::ToString($bytes).Replace("-", "")
    } finally {
        $generator.Dispose()
    }
}

if (-not (Test-Path -LiteralPath .env.compose)) {
    $config = "POSTGRES_PASSWORD=$(New-MedCoreSecret)`nSECRET_KEY=$(New-MedCoreSecret)`n"
    New-Item -Path .env.compose -ItemType File -Value $config | Out-Null
}
docker compose --env-file .env.compose up --build --detach --wait
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Write-Output "MedCore http://127.0.0.1:8080"
