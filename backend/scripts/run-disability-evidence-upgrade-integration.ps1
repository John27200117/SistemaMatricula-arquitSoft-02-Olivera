param(
  [switch]$ResumeAfterThirteenMigrations
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$isWindowsHost = ($env:OS -eq 'Windows_NT')
$npxCommand = if ($isWindowsHost) { 'npx.cmd' } else { 'npx' }
$npmCommand = if ($isWindowsHost) { 'npm.cmd' } else { 'npm' }

function Invoke-CheckedNativeCommand {
  param(
    [Parameter(Mandatory = $true)]
    [string] $Command,
    [Parameter(Mandatory = $true)]
    [string[]] $Arguments,
    [Parameter(Mandatory = $true)]
    [string] $FailureMessage
  )

  if (-not (Get-Command -Name $Command -ErrorAction SilentlyContinue)) {
    throw "$FailureMessage Executable was not found."
  }

  $previousErrorActionPreference = $ErrorActionPreference
  try {
    # Windows PowerShell 5.1 can surface native stderr as PowerShell errors.
    # Keep it visible without aborting before the native exit code is checked.
    $ErrorActionPreference = 'Continue'
    & $Command @Arguments
    $commandExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }

  if ($commandExitCode -ne 0) {
    throw "$FailureMessage (exit code $commandExitCode)."
  }
}

$backendDirectory = Split-Path -Parent $PSScriptRoot
$prismaDirectory = Join-Path $backendDirectory 'prisma'
$originalMigrations = Join-Path $prismaDirectory 'migrations'
$temporaryMigrations = Join-Path $prismaDirectory '.integration-migrations-eight'
$firstEight = @(
  '20261124120000_init',
  '20261125190000_fix_enrollment_vacancy_relation',
  '20261125200000_add_status_action_checks',
  '20261127090000_add_academic_catalog',
  '20261201231532_add_enrollment_applicant',
  '20261202120000_add_document_management',
  '20261203120000_add_normalized_student_document_unique',
  '20261204150000_add_2027_modality_assessment_allocation'
)

if ([string]::IsNullOrWhiteSpace($env:MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL)) {
  throw 'Set MATRICULA_ENROLLMENT_2027_UPGRADE_IT_DATABASE_URL for an explicitly allowlisted loopback integration database.'
}
if (Test-Path -LiteralPath $temporaryMigrations) {
  throw 'Temporary migration directory already exists; inspect it and remove it manually before retrying.'
}
$createdTemporaryMigrations = $false

Push-Location $backendDirectory
try {
  if ($ResumeAfterThirteenMigrations) {
    # Resume is read/prepare-only for migrations: never redeploy against a DB
    # that already contains the thirteen migrations.
    Invoke-CheckedNativeCommand $npxCommand @('prisma', 'migrate', 'status', '--config=prisma-enrollment-2027-integration.config.ts') 'Thirteen-migration status check failed; no integration fixtures were prepared.'
    Invoke-CheckedNativeCommand $npxCommand @('tsx', 'scripts/prepare-historical-evidence-upgrade-fixture.ts', 'verify-after-upgrade') 'Historical compatibility verification failed; no integration fixtures were prepared.'
  } else {
    # The helper validates the exact loopback database, PostgreSQL 17, and emptiness.
    Invoke-CheckedNativeCommand $npxCommand @('tsx', 'scripts/prepare-historical-evidence-upgrade-fixture.ts', 'assert-empty') 'Isolated target preflight failed; no migrations were run.'

    New-Item -ItemType Directory -Path $temporaryMigrations | Out-Null
    $createdTemporaryMigrations = $true
    foreach ($name in $firstEight) {
      Copy-Item -LiteralPath (Join-Path $originalMigrations $name) -Destination $temporaryMigrations -Recurse
    }
    Copy-Item -LiteralPath (Join-Path $originalMigrations 'migration_lock.toml') -Destination $temporaryMigrations

    Invoke-CheckedNativeCommand $npxCommand @('prisma', 'migrate', 'deploy', '--config=prisma-disability-evidence-upgrade.config.ts') 'Replay of the first eight migrations failed; stopped before fixture insertion.'
    Invoke-CheckedNativeCommand $npxCommand @('prisma', 'migrate', 'status', '--config=prisma-disability-evidence-upgrade.config.ts') 'Eight-migration status check failed; stopped before fixture insertion.'

    Invoke-CheckedNativeCommand $npxCommand @('tsx', 'scripts/prepare-historical-evidence-upgrade-fixture.ts', 'seed-before-v9') 'Legacy fixture insertion failed; stopped before migration nine.'

    Invoke-CheckedNativeCommand $npxCommand @('prisma', 'migrate', 'deploy', '--config=prisma-enrollment-2027-integration.config.ts') 'A migration after the eight-migration fixture stage failed; stopped before integration tests.'
    Invoke-CheckedNativeCommand $npxCommand @('prisma', 'migrate', 'status', '--config=prisma-enrollment-2027-integration.config.ts') 'Thirteen-migration status check failed; stopped before integration tests.'
    Invoke-CheckedNativeCommand $npxCommand @('tsx', 'scripts/prepare-historical-evidence-upgrade-fixture.ts', 'verify-after-upgrade') 'Historical compatibility verification failed; stopped before integration tests.'
  }

  Invoke-CheckedNativeCommand $npxCommand @('tsx', 'scripts/prepare-historical-evidence-upgrade-fixture.ts', 'prepare-post-upgrade-test-fixtures') 'Historical review/complementary fixtures are inconsistent; integration was not started.'

  $oldFlag = $env:RUN_ENROLLMENT_2027_PG_INTEGRATION
  try {
    $env:RUN_ENROLLMENT_2027_PG_INTEGRATION = '1'
    Invoke-CheckedNativeCommand $npmCommand @('test', '--', '--runTestsByPath', 'test/enrollment-2027-integrity.postgres.integration.e2e-spec.ts', '--runInBand') 'PostgreSQL integration suite failed.'
  } finally {
    if ($null -eq $oldFlag) { Remove-Item Env:RUN_ENROLLMENT_2027_PG_INTEGRATION -ErrorAction SilentlyContinue }
    else { $env:RUN_ENROLLMENT_2027_PG_INTEGRATION = $oldFlag }
  }
} catch {
  [Console]::Error.WriteLine("PostgreSQL integration runner failed: $($_.Exception.Message)")
  $global:LASTEXITCODE = 1
  throw
} finally {
  Pop-Location
  if ($createdTemporaryMigrations -and (Test-Path -LiteralPath $temporaryMigrations)) {
    $resolvedTemp = [IO.Path]::GetFullPath($temporaryMigrations)
    $resolvedPrisma = [IO.Path]::GetFullPath($prismaDirectory) + [IO.Path]::DirectorySeparatorChar
    if (-not $resolvedTemp.StartsWith($resolvedPrisma, [StringComparison]::OrdinalIgnoreCase)) {
      throw 'Refusing cleanup because temporary migration path escaped backend/prisma.'
    }
    Remove-Item -LiteralPath $resolvedTemp -Recurse -Force
  }
}
