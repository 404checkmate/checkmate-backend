import type { Test } from 'supertest';
import { api, createE2eApp, E2eContext } from './helpers/app';
import { createTripWithItem, resetDb, signUp, TestUser } from './helpers/db';

/**
 * 여행·항목 권한: 소유자(owner), 수락한 멤버(member), 초대만 받은 사람(pending), 남(outsider).
 * 남과 pending 은 어떤 경로로도 남의 여행을 읽거나 바꾸지 못해야 한다.
 */
describe('여행·항목 권한 (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);

  let owner: TestUser;
  let member: TestUser;
  let pending: TestUser;
  let outsider: TestUser;
  let tripId: string;
  let itemId: string;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDb(ctx.prisma);
    ctx.openai.calls = 0;
    owner = await signUp(ctx.app, ctx.prisma, 'owner');
    member = await signUp(ctx.app, ctx.prisma, 'member');
    pending = await signUp(ctx.app, ctx.prisma, 'pending');
    outsider = await signUp(ctx.app, ctx.prisma, 'outsider');

    const { trip, item } = await createTripWithItem(ctx.prisma, owner.userId);
    tripId = trip.id.toString();
    itemId = item.id.toString();
    await ctx.prisma.tripMember.createMany({
      data: [
        { tripId: trip.id, userId: member.userId, status: 'accepted', invitedBy: owner.userId },
        { tripId: trip.id, userId: pending.userId, status: 'pending', invitedBy: owner.userId },
      ],
    });
  });

  afterAll(() => ctx.app.close());

  type Call = [name: string, send: (auth: { Authorization: string }) => Test];
  const forbiddenCalls = (): Call[] => [
    ['여행 상세 조회', (a) => http().get(`/api/trips/${tripId}`).set(a)],
    ['여행 수정', (a) => http().patch(`/api/trips/${tripId}`).set(a).send({ title: 'hacked' })],
    ['여행 삭제', (a) => http().delete(`/api/trips/${tripId}`).set(a)],
    ['체크리스트 조회', (a) => http().get(`/api/checklists/by-trip/${tripId}`).set(a)],
    ['후보 항목 조회', (a) => http().get(`/api/checklists/by-trip/${tripId}/candidates`).set(a)],
    ['체크리스트 생성 요청', (a) => http().post(`/api/checklists/generate/${tripId}`).set(a)],
    ['생성 상태 조회', (a) => http().get(`/api/checklists/generate/${tripId}/status`).set(a)],
    [
      '항목 추가',
      (a) =>
        http()
          .post(`/api/checklists/by-trip/${tripId}/items`)
          .set(a)
          .send({
            items: [
              {
                title: 'hacked',
                categoryCode: 'documents',
                prepType: 'item',
                baggageType: 'none',
                source: 'user_added',
                orderIndex: 99,
              },
            ],
          }),
    ],
    ['항목 수정', (a) => http().patch(`/api/checklists/items/${itemId}`).set(a).send({ title: 'hacked' })],
    ['항목 삭제', (a) => http().delete(`/api/checklists/items/${itemId}`).set(a)],
    ['항목 선택', (a) => http().post(`/api/checklists/items/${itemId}/select`).set(a)],
    ['항목 선택 해제', (a) => http().post(`/api/checklists/items/${itemId}/deselect`).set(a)],
    ['항목 체크', (a) => http().post(`/api/checklists/items/${itemId}/check`).set(a).send({ action: 'checked' })],
    ['가이드 보관함 목록', (a) => http().get(`/api/trips/${tripId}/guide-archives`).set(a)],
    ['가이드 보관함 저장', (a) => http().post(`/api/trips/${tripId}/guide-archives`).set(a).send({ name: 'hacked' })],
    ['멤버 목록', (a) => http().get(`/api/trips/${tripId}/members`).set(a)],
  ];

  describe.each([
    ['남(outsider)', () => outsider],
    ['초대 수락 전(pending)', () => pending],
  ])('%s', (_label, who) => {
    it.each(forbiddenCalls().map(([name]) => [name]))('%s → 403', async (name) => {
      const [, send] = forbiddenCalls().find(([n]) => n === name)!;
      const res = await send(who().auth);
      expect(res.status).toBe(403);
    });

    it('막힌 뒤에도 데이터는 그대로이고 OpenAI 는 호출되지 않는다', async () => {
      for (const [, send] of forbiddenCalls()) await send(who().auth);

      const trip = await ctx.prisma.trip.findUniqueOrThrow({ where: { id: BigInt(tripId) } });
      expect(trip.title).toBe('e2e 여행');
      expect(trip.deletedAt).toBeNull();
      const items = await ctx.prisma.checklistItem.findMany({ where: { checklist: { tripId: BigInt(tripId) } } });
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ title: '여권', deletedAt: null, isChecked: false, isSelected: true });
      expect(await ctx.prisma.guideArchive.count()).toBe(0);
      expect(ctx.openai.calls).toBe(0);
    });
  });

  it('소유자는 조회·수정할 수 있다', async () => {
    await http().get(`/api/trips/${tripId}`).set(owner.auth).expect(200);
    await http().get(`/api/checklists/by-trip/${tripId}`).set(owner.auth).expect(200);
    await http().patch(`/api/checklists/items/${itemId}`).set(owner.auth).send({ title: '여권 사본' }).expect(200);
  });

  it('수락한 멤버는 조회·항목 수정은 되지만 여행 삭제는 못 한다', async () => {
    await http().get(`/api/trips/${tripId}`).set(member.auth).expect(200);
    await http().get(`/api/checklists/by-trip/${tripId}`).set(member.auth).expect(200);
    await http().patch(`/api/checklists/items/${itemId}`).set(member.auth).send({ title: '여권 사본' }).expect(200);
    await http().delete(`/api/trips/${tripId}`).set(member.auth).expect(403);
  });

  it('없는 여행은 404', async () => {
    await http().get('/api/trips/999999').set(owner.auth).expect(404);
  });
});
