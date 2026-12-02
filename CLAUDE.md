# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Checkmate Backend — AI 여행 체크리스트 서비스 백엔드. NestJS + Prisma + PostgreSQL (Supabase-hosted), with OpenAI for checklist generation.

## Commands

```bash
# Development
npm run start:dev         # Hot-reload dev server
npm run start:prod        # Run compiled dist/main.js

# Build & lint
npm run build             # nest build (TypeScript compile)
npm run lint              # ESLint with auto-fix
npm run format            # Prettier

# Tests
npm test                  # Unit tests (*.spec.ts under src/)
npm run test:watch        # Watch mode
npm run test:cov          # Coverage report
npm run test:e2e:prepare  # e2e 용 DB 준비 (schema.prisma 로 db push + seed) — E2E_DATABASE_URL 만 사용
npm run test:e2e          # E2E tests (test/jest-e2e.json config, 실제 Postgres 필요)
npm run lint:check        # CI 와 같은 lint (경고도 실패)

# Database
npm run prisma:generate   # Regenerate Prisma client after schema change
npm run prisma:migrate    # Create and apply dev migration (interactive)
npm run prisma:migrate:deploy  # Apply migrations in production
npm run prisma:studio     # Prisma Studio at localhost:5555
npm run prisma:seed       # Seed database

# LLM testing
npm run llm:test          # scripts/test-llm.ts smoke test
```

### E2E tests

`test/*.e2e-spec.ts` boot the real `AppModule` + `configureApp()` (same as `main.ts`) against a throwaway Postgres. Only `OpenaiService` is faked (`test/helpers/app.ts`).

```bash
docker run -d --name checkmate-e2e-pg -p 127.0.0.1:55432:5432 \
  -e POSTGRES_USER=e2e -e POSTGRES_PASSWORD=e2e -e POSTGRES_DB=checkmate_e2e \
  --tmpfs /var/lib/postgresql/data postgres:16-alpine
npm run test:e2e:prepare
npm run test:e2e
```

- The local `.env` points at the production DB. `test/setup-env.ts` overrides `DATABASE_URL`/auth env from `E2E_DATABASE_URL` (default `127.0.0.1:55432`) and **refuses to run unless the host is local** — tests truncate tables.
- Tokens are HS256 signed with a test secret (`test/helpers/auth.ts`). Rate limiting is per IP, so `api()` sends a fresh `CF-Connecting-IP` per request.
- CI (`.github/workflows/ci.yml`) runs lint · build · unit tests, and e2e with a Postgres service container on every PR.
- `prisma/migrations` is **behind** `schema.prisma` (missing `UserEventType` values, `llm_context_caches`, nullable `user_events.user_id`, `trip_cities.custom_city_name`, …). Production was synced with `db push`, so e2e also uses `db push`, not `migrate deploy`.

Local Postgres via Docker (optional — production/dev DB is Supabase PostgreSQL; or point `DATABASE_URL` at any Postgres):
```bash
docker-compose up -d
```

## Architecture

### Request Lifecycle

Every incoming request passes through globally-registered providers in `app.module.ts`:
1. **SupabaseJwtGuard** — Validates `Authorization: Bearer <token>`. Tries HS256 → ES256/JWKS → Supabase admin API in order. Skipped on routes decorated with `@Public()`. Routes with `@OptionalAuth()` (e.g. `POST /analytics/events`) accept guests but attach `request.user` when a valid token is present.
2. **ClientIpThrottlerGuard** — 60 requests per 60 seconds per client IP. Render sits behind Cloudflare, so the IP comes from `CF-Connecting-IP` (falls back to `req.ip`); `X-Forwarded-For` is ignored because Render appends to client-supplied values. It logs `rate-limit tracker source=... path=...` the first time each source is seen. After boot the first line is always `source=req.ip path=/api/health` — Render's internal health check doesn't pass through Cloudflare, so that is expected; real traffic should then log `source=cf-connecting-ip`.
3. **LoggingInterceptor** — Logs method, URL, and duration on every response.
4. **ValidationPipe** (`app.setup.ts`, shared by `main.ts` and e2e) — Whitelist + forbidNonWhitelisted + transform + implicit conversion.
5. **HttpExceptionFilter** (`app.setup.ts`) — All exceptions serialized as `{ success: false, error: { code, message, details }, path, timestamp }`.

### Authentication Flow

- Supabase handles OAuth (Google / Kakao) and issues JWTs.
- `SupabaseJwtGuard` decodes and verifies the JWT, then populates `request.user` as `AuthUser { supabaseId, userId, email, provider }`.
- **JIT user provisioning**: on the first successful auth for an unknown Supabase ID, `UsersService.findOrCreate()` inserts a new `User` row automatically.
- `@CurrentUser()` decorator injects the `AuthUser` from the request. `@Public()` bypasses the guard entirely.
- Dev bypass: set `AUTH_DEV_BYPASS=true` in `.env` (disallowed in production) to skip JWT verification.

### Module Layout (`src/`)

```
common/         # Guards, interceptors, filters, decorators, JWT utils
config/         # configuration.ts (typed env), validation.ts (Zod schema)
infra/
  prisma/       # Global PrismaModule + PrismaService (singleton client)
  supabase/     # Global SupabaseModule + SupabaseService (admin client)
modules/
  auth/         # Session/verify endpoints
  users/        # Profile, onboarding, consent, passport
  master/       # Read-only reference data (countries, cities, categories, styles)
  trips/        # Trip CRUD + companions, flights, travel styles
  checklists/   # Checklist + item management; split into ChecklistService and ChecklistItemService
  llm/          # OpenAI wrapper (openai.service.ts) — synchronous LLM calls
  guide-archives/ # Archived guide management (uses $transaction for create)
  analytics/    # UserEvent tracking
```

### Database (Prisma + PostgreSQL)

Schema at `prisma/schema.prisma`. Key conventions:
- All IDs are `BigInt @id @default(autoincrement())`. BigInt is serialized to `string` in JSON responses (patched in `main.ts`).
- Column names use `snake_case` mapped from camelCase via `@map`.
- Soft deletes on `User` via `deletedAt`; index on `@@index([deletedAt])`.
- `DIRECT_URL` env var is used for migration commands (bypasses connection pooler).
- Preview feature: `fullTextSearchPostgres`.

Core domain models: `User` → `Trip` → `Checklist` → `ChecklistItem`. Master data (`Country`, `City`, category/style tables) is seeded and read-only at runtime.

### LLM Integration

`LlmModule` wraps OpenAI via `openai.service.ts`. Checklist generation runs **synchronously** during the request that triggers it — `LlmService.requestChecklist` records an `llm_generations` row and `ChecklistsService` calls OpenAI inline. The `LlmStatus` enum (`pending | success | failed`) tracks generation state. Default model: `gpt-4o-mini` (overridable via `LLM_MODEL` env var).

> Async processing via BullMQ + Redis is **planned, not implemented** — see the `TODO(next PR)` in `llm.service.ts`. `@nestjs/bullmq`/`bullmq` are installed as dependencies but no queue, worker, or `BullModule` is wired up yet.

### Environment Variables

Key vars (see `.env.example` for full list):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Prisma connection (pooler-safe) |
| `DIRECT_URL` | Direct Postgres URL for migrations |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_JWT_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` | Auth verification & admin API |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | Reserved for planned BullMQ queue (currently unused) |
| `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` | OpenAI config |
| `CORS_ORIGIN` | Comma-separated allowed origins |
| `AUTH_DEV_BYPASS` | Skip JWT in development (forbidden in prod) |

Validated at startup via Zod in `src/config/validation.ts` — misconfigured env causes immediate crash with a clear message.
