param(
    [ValidateSet('Run','Start','Web','Status','Stop','StopAll','Check')][string]$Mode='Status',
    [ValidateSet('V2','V3')][string]$Version='V3'
)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $env:MEDICAL_LOCAL_VERSION=$Version
    $localKey=Join-Path (Get-Location).Path '.env.medical-selected-key'
    if (Test-Path -LiteralPath $localKey) {
        $env:MEDICAL_SELECTED_KEY=(Get-Content -Raw -LiteralPath $localKey).Trim()
    } elseif ($Mode -in @('Run','Start','Web')) {
        $env:MEDICAL_SELECTED_KEY=[Guid]::NewGuid().ToString('N')+[Guid]::NewGuid().ToString('N')
        [IO.File]::WriteAllText($localKey,$env:MEDICAL_SELECTED_KEY)
    } else {
        $env:MEDICAL_SELECTED_KEY='compose-check-only-unused-key'
    }
    if ($Mode -in @('Run','Start','Web')) {
        $active=@(docker ps --format '{{.Names}}')
        if ($LASTEXITCODE) { throw 'Docker status unavailable' }
        if ($active -match '(medical-local|medical-v3-web-e2e-model|medical-v3cmp|medical-r2-|medical-v3-20261126-)') {
            throw 'Another known local Medical worker is active. Stop it explicitly before switching.'
        }
    }
    $cfg=@('-f','docker-compose.yml','-f','docker-compose.medical-selected.yml','--profile','medical-selected')
    $sessionServices=@('backend','medical-selected','frontend')
    switch ($Mode) {
        Run {
            $worker=docker compose @cfg ps --status running -q medical-selected
            if ($LASTEXITCODE) { throw 'Could not inspect the selected Medical worker' }
            if ($worker) { throw 'The selected Medical worker already runs. Use -Mode Stop before starting a foreground session.' }

            docker compose @cfg up -d --wait --wait-timeout 120 db
            if ($LASTEXITCODE) { throw 'PostgreSQL did not become ready' }

            Write-Host "Starting the web app at http://localhost:3000 with Medical $Version. Wait for 'All configured models ready' before grading. Press Ctrl+C once to stop the session."
            $runExit=0
            try {
                # PostgreSQL runs independently from the attached session.
                docker compose @cfg up --no-deps --abort-on-container-exit --timeout 30 --menu=false @sessionServices
                $runExit=$LASTEXITCODE
            } finally {
                docker compose @cfg stop -t 30 @sessionServices
                if ($LASTEXITCODE) { Write-Warning 'Cleanup could not be confirmed. Use -Mode StopAll when Docker is available.' }
            }
            if ($runExit) { throw "Local session exited with code $runExit" }
        }
        Start { docker compose @cfg up -d --no-deps medical-selected }
        Web {
            docker compose @cfg up -d --no-deps medical-selected
            if ($LASTEXITCODE) { throw 'Medical worker did not start' }
            docker compose @cfg up -d backend frontend
        }
        Status {
            docker compose @cfg ps medical-selected
            if ($LASTEXITCODE) { throw 'Could not inspect model' }
            $worker=docker compose @cfg ps -q medical-selected
            if ($worker) {
                docker compose @cfg exec -T medical-selected /opt/local-models-venv/bin/python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8101/ready',timeout=5).read().decode())"
                $ready=$LASTEXITCODE
                docker compose @cfg logs --tail 100 medical-selected | Select-String 'MEDICAL_LOCAL_IDENTITY|readiness failed'
                if ($ready) { throw 'Medical worker is active but not ready' }
            }
        }
        Stop { docker compose @cfg stop -t 30 medical-selected }
        StopAll { docker compose @cfg stop -t 30 @sessionServices }
        Check { docker compose @cfg config --quiet }
    }
    if ($LASTEXITCODE) { throw "Local Medical action failed: $Mode" }
} finally {
    Pop-Location
}
