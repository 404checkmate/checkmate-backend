import { signSupabaseCompatibleJwt } from '../../src/common/auth/jwt.util';
import { E2E_JWT_SECRET } from '../setup-env';

type Provider = 'google' | 'kakao' | 'email';

/**
 * Supabase 가 발급하는 것과 같은 모양의 HS256 토큰.
 * provider 가 google/kakao 면 가드가 JIT 프로비저닝으로 users 행을 만든다.
 */
export function tokenFor(
  sub: string,
  opts: { provider?: Provider; email?: string; secret?: string; expiresInSec?: number } = {},
): string {
  const provider = opts.provider ?? 'google';
  return signSupabaseCompatibleJwt(
    {
      sub,
      email: opts.email ?? `${sub}@e2e.test`,
      app_metadata: { provider },
      user_metadata: { name: sub },
    },
    opts.secret ?? E2E_JWT_SECRET,
    { expiresInSec: opts.expiresInSec },
  );
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}
