# Prisma local y pruebas

## Comandos de pruebas

Para ejecutar un comando de Prisma destinado al entorno de pruebas, usar el wrapper desde `backend`:

```powershell
npm.cmd run prisma:test -- migrate status
```

El wrapper fija `DOTENV_CONFIG_PATH` a `backend/.env.test`, agrega `--config=prisma-test.config.ts` y rechaza argumentos de conexión alternativos o una configuración distinta. El archivo de configuración valida que la URL principal y la shadow apunten a `matricula_test_clean` y `matricula_test_clean_shadow`, respectivamente, en localhost:5433.

Este wrapper protege los comandos oficiales que se ejecuten a través de `npm run prisma:test`. No es una barrera del motor Prisma: si alguien invoca el CLI directamente y elige otro archivo con `--config`, el archivo de prueba no se carga y no puede impedirlo. Por ello, no se debe afirmar que una invocación directa con configuración alternativa está bloqueada. La misma limitación aplica a `prisma7.config.ts`: un archivo alternativo elegido directamente no ejecuta sus validaciones. Revisar siempre el comando y su `--config` antes de ejecutar operaciones.

## Desarrollo

Los comandos Prisma de desarrollo que cargan `prisma7.config.ts` validan `DIRECT_URL` y solo aceptan `matricula_dev` en localhost:5433. Los argumentos que sustituyen la URL se rechazan. `generate`, `validate`, `format`, `version` y la ayuda no requieren una conexión.

No usar claves Supabase ni URLs remotas como destino de Prisma local.
