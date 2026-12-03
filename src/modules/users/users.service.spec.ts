import { Logger } from '@nestjs/common';
import { UsersService, clearSocialLoginUserIdCache } from './users.service';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { SupabaseService } from '../../infra/supabase/supabase.service';

/** resolveUserIdFromSocialLogin 의 userId 캐시 — 인증 가드가 요청마다 DB 를 조회하지 않게 한다 (QA C2). */
describe('UsersService.resolveUserIdFromSocialLogin', () => {
  const identity = { provider: 'google' as const, providerUserId: 'sub-1', email: 'a@example.com' };

  function makeService() {
    const linkedUser = { id: 7n, deletedAt: null };
    const prisma = {
      userAuthProvider: {
        findUnique: jest.fn().mockResolvedValue({ user: linkedUser }),
        deleteMany: jest.fn(),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 7n }),
        update: jest.fn(),
      },
      friendship: { deleteMany: jest.fn() },
      friendInvite: { deleteMany: jest.fn() },
      tripMember: { deleteMany: jest.fn() },
      tripInvite: { deleteMany: jest.fn() },
      trip: { updateMany: jest.fn() },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    const supabase = { admin: { auth: { admin: { deleteUser: jest.fn() } } } };
    const service = new UsersService(
      prisma as unknown as PrismaService,
      supabase as unknown as SupabaseService,
    );
    return { service, prisma };
  }

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => clearSocialLoginUserIdCache());

  it('같은 identity 는 두 번째부터 DB 를 조회하지 않는다', async () => {
    const { service, prisma } = makeService();
    await expect(service.resolveUserIdFromSocialLogin(identity)).resolves.toBe(7n);
    await expect(service.resolveUserIdFromSocialLogin(identity)).resolves.toBe(7n);
    expect(prisma.userAuthProvider.findUnique).toHaveBeenCalledTimes(1);
  });

  it('provider 가 다르면 따로 캐시한다', async () => {
    const { service, prisma } = makeService();
    await service.resolveUserIdFromSocialLogin(identity);
    await service.resolveUserIdFromSocialLogin({ ...identity, provider: 'kakao' });
    expect(prisma.userAuthProvider.findUnique).toHaveBeenCalledTimes(2);
  });

  it('10분이 지나면 다시 조회한다', async () => {
    const { service, prisma } = makeService();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await service.resolveUserIdFromSocialLogin(identity);
    now.mockReturnValue(1_000_000 + 10 * 60_000 + 1);
    await service.resolveUserIdFromSocialLogin(identity);
    expect(prisma.userAuthProvider.findUnique).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('탈퇴하면 캐시에서 빠져, 재가입 때 새로 프로비저닝된다', async () => {
    const { service, prisma } = makeService();
    await service.resolveUserIdFromSocialLogin(identity);
    await service.deleteMe(7n, 'sub-1');

    // 탈퇴로 링크가 지워졌고, 재로그인하면 새 사용자(8)가 만들어지는 상황
    prisma.userAuthProvider.findUnique.mockResolvedValue(null);
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.$transaction.mockResolvedValue({ id: 8n });

    await expect(service.resolveUserIdFromSocialLogin(identity)).resolves.toBe(8n);
    expect(prisma.userAuthProvider.findUnique).toHaveBeenCalledTimes(2);
  });

  it('탈퇴한 사용자 id 는 다시 캐시에 넣지 않는다 (탈퇴 도중 시작된 요청)', async () => {
    const { service, prisma } = makeService();
    await service.deleteMe(7n, 'sub-1');
    // 탈퇴 직전에 시작된 요청이 예전 링크를 읽은 상황
    await service.resolveUserIdFromSocialLogin(identity);
    await service.resolveUserIdFromSocialLogin(identity);
    expect(prisma.userAuthProvider.findUnique).toHaveBeenCalledTimes(2);
  });
});
