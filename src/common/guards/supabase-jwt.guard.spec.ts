import { ExecutionContext, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef, Reflector } from '@nestjs/core';
import { SupabaseJwtGuard } from './supabase-jwt.guard';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { IS_OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { signSupabaseCompatibleJwt } from '../auth/jwt.util';
import type { SupabaseService } from '../../infra/supabase/supabase.service';

// jose 는 ESM 전용이라 jest(CJS)에서 못 읽는다. 이 테스트는 HS256 경로만 다루므로 ES256 검증은 항상 실패로 둔다.
jest.mock('jose', () => ({
  createRemoteJWKSet: jest.fn(),
  jwtVerify: jest.fn().mockRejectedValue(new Error('no jwks in tests')),
}));

const SECRET = 'test-secret-test-secret-test-secret';

function makeGuard(meta: { public?: boolean; optional?: boolean }) {
  const config = {
    get: (key: string) =>
      ({
        'supabase.jwtSecret': SECRET,
        'supabase.url': '',
        'app.nodeEnv': 'production',
        'auth.devBypass': false,
      })[key],
  } as unknown as ConfigService;
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === IS_PUBLIC_KEY ? !!meta.public : key === IS_OPTIONAL_AUTH_KEY ? !!meta.optional : undefined,
  } as unknown as Reflector;
  const users = { findOrCreateFromSocialLogin: jest.fn().mockResolvedValue({ id: 42n }) };
  const moduleRef = { get: jest.fn().mockResolvedValue(users) } as unknown as ModuleRef;
  // admin 폴백은 실패하도록 (SERVICE_ROLE_KEY 미설정 상황)
  const supabase = {
    get admin() {
      throw new Error('no service role');
    },
  } as unknown as SupabaseService;
  return new SupabaseJwtGuard(config, reflector, moduleRef, supabase);
}

function ctx(headers: Record<string, string>) {
  const req: { method: string; originalUrl: string; headers: Record<string, string>; user?: unknown } = {
    method: 'POST',
    originalUrl: '/api/analytics/events',
    headers,
  };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { context, req };
}

const validToken = () =>
  signSupabaseCompatibleJwt(
    { sub: 'supabase-uuid-1', email: 'a@example.com', app_metadata: { provider: 'google' } },
    SECRET,
  );

describe('SupabaseJwtGuard', () => {
  beforeAll(() => Logger.overrideLogger(false));

  describe('일반 라우트', () => {
    it('토큰이 없으면 401', async () => {
      const { context } = ctx({});
      await expect(makeGuard({}).canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('무효 토큰이면 401', async () => {
      const { context } = ctx({ authorization: 'Bearer not.a.jwt' });
      await expect(makeGuard({}).canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('유효 토큰이면 통과하고 user 를 붙인다', async () => {
      const { context, req } = ctx({ authorization: `Bearer ${validToken()}` });
      await expect(makeGuard({}).canActivate(context)).resolves.toBe(true);
      expect(req.user).toMatchObject({ supabaseId: 'supabase-uuid-1', userId: 42n, provider: 'google' });
    });
  });

  describe('@OptionalAuth 라우트', () => {
    it('토큰이 없으면 비로그인으로 통과', async () => {
      const { context, req } = ctx({});
      await expect(makeGuard({ optional: true }).canActivate(context)).resolves.toBe(true);
      expect(req.user).toBeUndefined();
    });

    it('무효 토큰이면 401 대신 비로그인으로 통과', async () => {
      const { context, req } = ctx({ authorization: 'Bearer not.a.jwt' });
      await expect(makeGuard({ optional: true }).canActivate(context)).resolves.toBe(true);
      expect(req.user).toBeUndefined();
    });

    it('유효 토큰이면 user 를 붙인다', async () => {
      const { context, req } = ctx({ authorization: `Bearer ${validToken()}` });
      await expect(makeGuard({ optional: true }).canActivate(context)).resolves.toBe(true);
      expect(req.user).toMatchObject({ userId: 42n });
    });
  });

  it('@Public 라우트는 토큰을 보지 않고 통과', async () => {
    const { context, req } = ctx({ authorization: `Bearer ${validToken()}` });
    await expect(makeGuard({ public: true }).canActivate(context)).resolves.toBe(true);
    expect(req.user).toBeUndefined();
  });
});
