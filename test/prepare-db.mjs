#!/usr/bin/env node
/**
 * e2e 용 DB 준비: schema.prisma 로 테이블을 만들고(db push) 기준 데이터를 seed 한다.
 *
 * - `prisma migrate deploy` 대신 `db push` 를 쓰는 이유: prisma/migrations 가 schema.prisma 보다 뒤처져 있어
 *   (UserEventType 값·llm_context_caches 등 누락) 마이그레이션만으로는 지금 코드가 도는 스키마가 안 나온다.
 * - 로컬 .env 는 운영 DB 를 가리키므로 DATABASE_URL 을 직접 쓰지 않고 E2E_DATABASE_URL 만 받는다.
 *   호스트가 로컬/CI 컨테이너가 아니면 아무것도 하지 않고 끝낸다.
 *
 * 사용: npm run test:e2e:prepare   (E2E_DATABASE_URL 미설정 시 postgresql://e2e:e2e@127.0.0.1:55432/checkmate_e2e)
 */
import { spawnSync } from 'node:child_process';

const url = process.env.E2E_DATABASE_URL || 'postgresql://e2e:e2e@127.0.0.1:55432/checkmate_e2e';
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', 'postgres'].includes(host)) {
  console.error(`[e2e:prepare] E2E_DATABASE_URL 호스트(${host})가 로컬이 아니라 중단합니다.`);
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
const run = (cmd, args) => {
  console.log(`[e2e:prepare] ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run('npx', ['prisma', 'db', 'push', '--skip-generate']);
run('npx', ['ts-node', '--transpile-only', 'prisma/seed.ts']);
console.log(`[e2e:prepare] 준비 완료 (${host})`);
