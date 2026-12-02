/**
 * e2e 테스트 환경변수. AppModule 이 import 되기 전에 jest `setupFiles` 로 실행된다.
 *
 * - 로컬 `.env` 는 운영 Supabase DB 를 가리키므로, 여기서 DB·인증 관련 값을 전부 덮어쓴다.
 *   (@nestjs/config 와 Prisma 모두 이미 설정된 process.env 를 .env 보다 우선한다.)
 * - DB 호스트가 로컬/CI 컨테이너가 아니면 테스트를 시작하지 않는다. 테스트는 테이블을 비우기 때문이다.
 */
export const E2E_JWT_SECRET = 'e2e-only-jwt-secret-not-used-anywhere-else';

const DEFAULT_E2E_DATABASE_URL = 'postgresql://e2e:e2e@127.0.0.1:55432/checkmate_e2e';
const ALLOWED_DB_HOSTS = new Set(['127.0.0.1', 'localhost', 'postgres']);

const databaseUrl = process.env.E2E_DATABASE_URL || DEFAULT_E2E_DATABASE_URL;
const host = new URL(databaseUrl).hostname;
if (!ALLOWED_DB_HOSTS.has(host)) {
  throw new Error(
    `[e2e] E2E_DATABASE_URL 호스트(${host})가 로컬이 아닙니다. 테스트는 테이블을 비우므로 로컬/CI DB 에서만 돌립니다.`,
  );
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  DIRECT_URL: databaseUrl,
  // HS256 경로만 쓰도록: JWKS(SUPABASE_URL)·admin getUser(SERVICE_ROLE_KEY) 폴백은 끈다.
  SUPABASE_JWT_SECRET: E2E_JWT_SECRET,
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  AUTH_DEV_BYPASS: 'false',
  // OpenAI 는 테스트에서 가짜로 바꾼다. 키가 비어 있으면 실수로 실제 호출이 나가도 실패한다.
  LLM_API_KEY: '',
  CORS_ORIGIN: 'http://localhost:5173',
  ADMIN_EMAILS: 'admin@e2e.test',
  TEAM_MEMBER_EMAILS: '',
});
