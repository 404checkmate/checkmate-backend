import { api, createE2eApp, E2eContext } from './helpers/app';
import { bearer, tokenFor } from './helpers/auth';
import { createTripWithItem, resetDb, signUp, TestUser } from './helpers/db';

const event = (over: Record<string, unknown> = {}) => ({
  sessionId: 'sess-e2e',
  eventType: 'page_view',
  metadata: { path: '/' },
  ...over,
});

describe('지표 수집 POST /api/analytics/events (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);
  const send = (body: unknown, auth?: { Authorization: string }) => {
    const req = http().post('/api/analytics/events');
    if (auth) req.set(auth);
    return req.send(body as object);
  };

  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    alice = await signUp(ctx.app, ctx.prisma, 'alice');
    bob = await signUp(ctx.app, ctx.prisma, 'bob');
  });
  afterAll(() => ctx.app.close());

  describe('잘못된 입력은 500 이 아니라 400', () => {
    it.each([
      ['배열이 아닌 바디', { sessionId: 's', eventType: 'page_view' }],
      ['없는 eventType', [event({ eventType: 'hack' })]],
      ['sessionId 없음', [{ eventType: 'page_view' }]],
      ['숫자가 아닌 userId', [event({ userId: '1 OR 1=1' })]],
      ['허용하지 않은 필드', [event({ isAdmin: true })]],
      ['날짜 형식이 아닌 occurredAt', [event({ occurredAt: 'yesterday' })]],
      ['객체가 아닌 metadata', [event({ metadata: 'x' })]],
    ])('%s → 400', async (_name, body) => {
      await send(body).expect(400);
      expect(await ctx.prisma.userEvent.count()).toBe(0);
    });

    it('한 번에 51개 이상 → 400', async () => {
      await send(Array.from({ length: 51 }, () => event())).expect(400);
      expect(await ctx.prisma.userEvent.count()).toBe(0);
    });
  });

  it('비로그인 이벤트는 202 로 받고 userId 없이 저장한다', async () => {
    await send([event(), event({ eventType: 'cta_click' })]).expect(202);
    const rows = await ctx.prisma.userEvent.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.userId === null)).toBe(true);
  });

  it('토큰 없이 남의 userId 를 적어 보내면 userId 는 저장되지 않는다', async () => {
    await send([event({ userId: alice.userId.toString() })]).expect(202);
    const row = await ctx.prisma.userEvent.findFirstOrThrow();
    expect(row.userId).toBeNull();
  });

  it('토큰이 있으면 바디의 userId 대신 토큰의 사용자로 저장한다', async () => {
    await send([event({ userId: bob.userId.toString() })], alice.auth).expect(202);
    const row = await ctx.prisma.userEvent.findFirstOrThrow();
    expect(row.userId).toBe(alice.userId);
  });

  it('토큰으로 기록된 세션은 이후 토큰 없는 전송(sendBeacon)에서도 같은 사용자로 저장한다', async () => {
    await send([event({ sessionId: 'beacon-sess' })], alice.auth).expect(202);
    await send([
      event({ sessionId: 'beacon-sess', userId: alice.userId.toString(), eventType: 'cta_click' }),
      event({ sessionId: 'beacon-sess', userId: bob.userId.toString(), eventType: 'step_complete' }),
    ]).expect(202);

    const byType = Object.fromEntries(
      (await ctx.prisma.userEvent.findMany()).map((r) => [r.eventType, r.userId]),
    );
    expect(byType.cta_click).toBe(alice.userId);
    expect(byType.step_complete).toBeNull();
  });

  it('무효 토큰은 401 이 아니라 비로그인으로 처리한다', async () => {
    await send([event()], bearer('broken.token.value')).expect(202);
    const forged = tokenFor('alice', { secret: 'wrong-secret' });
    await send([event()], bearer(forged)).expect(202);
    const rows = await ctx.prisma.userEvent.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.userId === null)).toBe(true);
  });

  it('없는 tripId/itemId 는 버리고, 있는 것은 저장한다', async () => {
    const { trip, item } = await createTripWithItem(ctx.prisma, alice.userId);
    await send(
      [
        event({ tripId: '999999', itemId: '999999', eventType: 'item_checked' }),
        event({ tripId: trip.id.toString(), itemId: item.id.toString(), eventType: 'detail_check' }),
      ],
      alice.auth,
    ).expect(202);

    const byType = Object.fromEntries(
      (await ctx.prisma.userEvent.findMany()).map((r) => [r.eventType, r]),
    );
    expect(byType.item_checked).toMatchObject({ tripId: null, itemId: null });
    expect(byType.detail_check).toMatchObject({ tripId: trip.id, itemId: item.id });
  });

  it('미래 시각(occurredAt)은 지금으로 바꿔 저장한다', async () => {
    const before = Date.now();
    await send([event({ occurredAt: '2099-01-01T00:00:00.000Z' })]).expect(202);
    const row = await ctx.prisma.userEvent.findFirstOrThrow();
    expect(row.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(row.occurredAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });
});
