# Operaciones locales de PostgreSQL de producción

Render compila y ejecuta la API. Las comprobaciones de PostgreSQL y las operaciones de Prisma CLI se ejecutan por separado desde una estación local controlada que tenga la CA de Supabase disponible como archivo.

## Render

Configura `Root Directory` como `backend`, `Build Command` como:

```sh
npm ci --include=dev && npx prisma generate --config=prisma-production.config.ts && npm run build
```

Configura `Start Command` como:

```sh
npm run start:prod
```

El build no ejecuta preflight ni comandos de base de datos. Prisma Client se genera desde el esquema; `generate` no conecta a PostgreSQL. En el servicio de Render, configura `DATABASE_URL`, `SUPABASE_DEMO_PROJECT_REF` y `SUPABASE_DB_CA_CERT_PATH` para el runtime. La URL debe llevar `sslmode=verify-full`. Añade la CA como Secret File si el servicio la necesita al conectarse.

## Preparar una sesión temporal en Windows PowerShell

Ejecuta desde `backend`. Este procedimiento no lee `.env` ni `.env.test`: `DOTENV_CONFIG_PATH` apunta a una ruta inexistente para que `dotenv/config`, que carga `prisma-production.config.ts`, no tome valores de esos archivos. Las URLs se solicitan como entrada segura; no las pegues directamente en comandos ni las imprimas.

Usa el host directo o session pooler autorizado del proyecto `iekhbecgwbznxdpmncvz`, base `postgres`, puerto `5432`, y agrega `sslmode=verify-full` a ambas URLs. La URL directa se utiliza para el CLI; `DATABASE_URL` es la URL de runtime.

```powershell
Set-Location 'C:\ruta\al\repositorio\backend'

$names = @(
  'DIRECT_URL',
  'DATABASE_URL',
  'SUPABASE_DEMO_PROJECT_REF',
  'SUPABASE_DB_CA_CERT_PATH',
  'DOTENV_CONFIG_PATH'
)
$previous = @{}
foreach ($name in $names) {
  $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$directSecure = $null
$databaseSecure = $null
$directPlain = $null
$databasePlain = $null

function Convert-SecureInputToTemporaryText([Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
}

try {
  $env:SUPABASE_DEMO_PROJECT_REF = 'iekhbecgwbznxdpmncvz'
  $env:SUPABASE_DB_CA_CERT_PATH = (Resolve-Path -LiteralPath 'C:\secure\supabase-ca.pem').Path
  # An absent file makes dotenv/config skip repository .env files.
  $env:DOTENV_CONFIG_PATH = Join-Path $env:TEMP ("matricula-no-dotenv-{0}.env" -f [guid]::NewGuid())

  $directSecure = Read-Host 'DIRECT_URL (sslmode=verify-full)' -AsSecureString
  $databaseSecure = Read-Host 'DATABASE_URL (sslmode=verify-full)' -AsSecureString
  $directPlain = Convert-SecureInputToTemporaryText $directSecure
  $databasePlain = Convert-SecureInputToTemporaryText $databaseSecure
  $env:DIRECT_URL = $directPlain
  $env:DATABASE_URL = $databasePlain

  npx.cmd tsx scripts/production-postgres-preflight.ts
  if ($LASTEXITCODE -ne 0) { throw 'Production PostgreSQL preflight failed; no migration command was run.' }

  npx.cmd prisma migrate status --config=prisma-production.config.ts
  if ($LASTEXITCODE -ne 0) { throw 'Prisma migrate status reported an error or pending/diverged history.' }
}
finally {
  $directPlain = $null
  $databasePlain = $null
  if ($directSecure) { $directSecure.Dispose() }
  if ($databaseSecure) { $databaseSecure.Dispose() }
  foreach ($name in $names) {
    if ($null -eq $previous[$name]) {
      Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue
    }
    else {
      Set-Item -Path "Env:$name" -Value $previous[$name]
    }
  }
}
```

The input URLs exist as plaintext only in the PowerShell process environment while the commands run; the CA contents are never read into a command or logged. Close the PowerShell process after the operation. The scripts do not print complete URLs or credentials.

## Qué comprueba cada comando

`production-postgres-preflight.ts` valida el project ref, el host permitido, la base `postgres`, el modo `verify-full` y la CA PEM. Ejecuta solo consultas `SELECT` para identificar base, usuario, versión, esquema y tablas, y confirma que el repositorio contiene trece directorios de migración. No modifica datos.

`prisma migrate status --config=prisma-production.config.ts` recibe `DIRECT_URL` a través de la configuración protegida. Prisma Migrate utiliza su Schema Engine nativo, no el adaptador runtime `PrismaPg`. La configuración transforma la URL ya validada y añade la ruta CA (`sslcert`) y `sslaccept=strict`; el preflight/runtime `pg` usan la CA como `ssl.ca`, `rejectUnauthorized: true` y `sslmode=verify-full`. No se ejecuta `migrate deploy` en este procedimiento.

## Migraciones versionadas en orden

Los trece directorios presentes, ordenados por prefijo Prisma, son:

1. `20261124120000_init`
2. `20261125190000_fix_enrollment_vacancy_relation`
3. `20261125200000_add_status_action_checks`
4. `20261127090000_add_academic_catalog`
5. `20261201231532_add_enrollment_applicant`
6. `20261202120000_add_document_management`
7. `20261203120000_add_normalized_student_document_unique`
8. `20261204150000_add_2027_modality_assessment_allocation`
9. `20261204170000_add_disability_evidence_compatibility`
10. `20261205120000_fix_historical_assessment_trigger_ambiguity`
11. `20261205130000_fix_historical_disability_assessment_evidence_guard`
12. `20261205140000_fix_historical_enrollment_evidence_guard`
13. `20261206120000_guard_assessment_scope_integrity`

La lista local describe los archivos incluidos, no el estado remoto de la base. Usa `migrate status` para verificar el historial; esta guía no autoriza aplicar migraciones.

## Límites de seguridad

- No pongas URLs en argumentos de comandos, historial de PowerShell, archivos `.env`, scripts o logs.
- Conserva el CA como archivo local protegido; no lo copies al repositorio ni lo descargues automáticamente desde la conexión que se va a validar.
- No establezcas `NODE_TLS_REJECT_UNAUTHORIZED=0` ni uses `rejectUnauthorized: false`.
- Las URLs deben incluir `sslmode=verify-full`; no añadas parámetros de enrutamiento ni SSL alternativos a las URLs de origen.
- Para aplicar migraciones, solicita una autorización independiente y vuelve a confirmar el destino inmediatamente antes de la operación.
