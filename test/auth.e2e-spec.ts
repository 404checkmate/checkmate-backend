import { api, createE2eApp, E2eContext } from './helpers/app';
import { bearer, tokenFor } from './helpers/auth';
import { createTripWithItem, resetDb, signUp } from './helpers/db';

describe('인증 (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);

  beforeAll(async () => {
    ctx = await createE2eApp();
  });
  beforeEach(() => resetDb(ctx.prisma));
  afterAll(() => ctx.app.close());

  it('공개 엔드포인트(health)는 토큰 없이 200', async () => {
    const res = await http().get('/api/health').expect(200);
    expect(res.body).toMatchObject({ ok: true, db: 'up' });
  });

  it('보호된 엔드포인트는 토큰 없으면 401, 공통 에러 형식', async () => {
    const res = await http().get('/api/trips').expect(401);
    expect(res.body.success).toBe(false);
  });

  it('형식이 깨진 토큰은 401', async () => {
    await http().get('/api/trips').set(bearer('not-a-jwt')).expect(401);
  });

  it('다른 비밀키로 서명한 토큰은 401', async () => {
    const forged = tokenFor('attacker', { secret: 'some-other-secret' });
    await http().get('/api/trips').set(bearer(forged)).expect(401);
  });

  it('만료된 토큰은 401', async () => {
    const expired = tokenFor('late-user', { expiresInSec: -10 });
    await http().get('/api/trips').set(bearer(expired)).expect(401);
  });

  it('정상 토큰이면 200, 처음 보는 사용자는 users 행이 자동 생성된다', async () => {
    await http().get('/api/trips').set(bearer(tokenFor('new-user'))).expect(200);
    const link = await ctx.prisma.userAuthProvider.findUnique({
      where: { provider_providerUserId: { provider: 'google', providerUserId: 'new-user' } },
    });
    expect(link).not.toBeNull();
  });

  it('같은 사용자가 두 번 로그인해도 users 행은 하나', async () => {
    await http().get('/api/trips').set(bearer(tokenFor('twice'))).expect(200);
    await http().get('/api/trips').set(bearer(tokenFor('twice'))).expect(200);
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('여행 목록은 ?userId 로 남의 목록을 볼 수 없다 (소셜 로그인 사용자)', async () => {
    const victim = await signUp(ctx.app, ctx.prisma, 'victim');
    await createTripWithItem(ctx.prisma, victim.userId);
    const attacker = await signUp(ctx.app, ctx.prisma, 'attacker');

    const res = await http()
      .get(`/api/trips?userId=${victim.userId}`)
      .set(attacker.auth)
      .expect(200);
    expect(res.body).toEqual([]);
  });

  it('여행 목록은 ?userId 로 남의 목록을 볼 수 없다 (users 행이 없는 토큰, 예: 이메일 가입)', async () => {
    const victim = await signUp(ctx.app, ctx.prisma, 'victim2');
    await createTripWithItem(ctx.prisma, victim.userId);
    // provider 가 google/kakao 가 아니면 JIT 가 안 돼 userId 가 비어 있는 세션이 된다.
    const emailUserToken = tokenFor('email-signup', { provider: 'email' });

    const res = await http().get(`/api/trips?userId=${victim.userId}`).set(bearer(emailUserToken));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(res.body)).not.toContain('e2e 여행');
  });
});
