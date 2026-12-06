param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('status', 'deploy')]
  [string] $Action
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$backendDirectory = Split-Path -Parent $PSScriptRoot
Push-Location $backendDirectory
try {
  $prismaCli = Join-Path $backendDirectory 'node_modules/.bin/prisma.cmd'
  if (-not (Test-Path -LiteralPath $prismaCli -PathType Leaf)) {
    throw 'Local Prisma CLI is missing; install the locked dependencies first.'
  }
  if (-not $env:MATRICULA_REPLAY_DATABASE_URL) {
    throw 'MATRICULA_REPLAY_DATABASE_URL is required.'
  }

  $previousErrorActionPreference = $ErrorActionPreference
  try {
    # Prisma writes its normal "Loaded Prisma config" notice to stderr.
    # Windows PowerShell 5.1 can promote native stderr to a terminating error
    # under Stop, so capture both streams while invoking the trusted local CLI.
    $ErrorActionPreference = 'Continue'
    $validationOutput = @(& $prismaCli validate --config=prisma-replay.config.ts 2>&1)
    $validationExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
  if ($validationExitCode -ne 0) {
    throw "Prisma replay configuration validation failed (exit $validationExitCode); diagnostic output withheld."
  }

  $configLines = @(
    $validationOutput | ForEach-Object { $_.ToString() } |
      Where-Object { $_ -match 'Loaded Prisma config from\s+' }
  )
  if ($configLines.Count -ne 1) {
    throw 'Could not verify exactly one Prisma configuration was loaded; refusing to continue.'
  }

  $reportedConfig = ($configLines[0] -replace '^.*Loaded Prisma config from\s+', '').Trim().TrimEnd('.')
  $reportedConfigPath = if ([IO.Path]::IsPathRooted($reportedConfig)) {
    [IO.Path]::GetFullPath($reportedConfig)
  } else {
    [IO.Path]::GetFullPath((Join-Path $backendDirectory $reportedConfig))
  }
  $expectedConfigPath = [IO.Path]::GetFullPath(
    (Join-Path $backendDirectory 'prisma-replay.config.ts')
  )
  if (-not [string]::Equals(
    $reportedConfigPath,
    $expectedConfigPath,
    [StringComparison]::OrdinalIgnoreCase
  )) {
    throw 'Prisma loaded an unexpected config; refusing to run a database command.'
  }

  $previousErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $migrationOutput = @(& $prismaCli migrate $Action --config=prisma-replay.config.ts 2>&1)
    $migrationExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
  $migrationText = $migrationOutput -join [Environment]::NewLine

  if ($Action -eq 'status' -and $migrationExitCode -eq 1) {
    $expectedMigrations = @(
      '20261124120000_init',
      '20261125190000_fix_enrollment_vacancy_relation',
      '20261125200000_add_status_action_checks',
      '20261127090000_add_academic_catalog',
      '20261201231532_add_enrollment_applicant',
      '20261202120000_add_document_management',
      '20261203120000_add_normalized_student_document_unique',
      '20261204150000_add_2027_modality_assessment_allocation',
      '20261204170000_add_disability_evidence_compatibility',
      '20261205120000_fix_historical_assessment_trigger_ambiguity',
      '20261205130000_fix_historical_disability_assessment_evidence_guard',
      '20261205140000_fix_historical_enrollment_evidence_guard',
      '20261206120000_guard_assessment_scope_integrity'
    )
    $reportsPending = $migrationText -match '(?i)not yet been applied|pending migrations'
    $listsEveryExpectedMigration = @(
      $expectedMigrations | Where-Object { $migrationText.Contains($_) }
    ).Count -eq $expectedMigrations.Count
    $reportsOtherFailure = $migrationText -match '(?i)failed migration|migration history.*different|connection error|P100[0-9]|P101[0-9]'

    if (-not ($reportsPending -and $listsEveryExpectedMigration) -or $reportsOtherFailure) {
      throw 'Prisma migrate status returned a nonzero result that was not the expected pending state; output withheld.'
    }
    $global:LASTEXITCODE = 0
  } elseif ($migrationExitCode -ne 0) {
    throw "Prisma migrate $Action failed with exit code $migrationExitCode; diagnostic output withheld."
  }

  $safeOutput = $migrationText -replace '(?i)postgres(?:ql)?://[^\s"'']+', '[connection redacted]'
  Write-Output $safeOutput
} finally {
  Pop-Location
}
