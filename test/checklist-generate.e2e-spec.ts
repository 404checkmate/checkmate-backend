import { ChecklistsService } from '../src/modules/checklists/checklists.service';
import { api, createE2eApp, E2eContext } from './helpers/app';
import { createBareTrip, resetDb, signUp, TestUser } from './helpers/db';

/**
 * POST /checklists/generate/:tripId 는 202 를 먼저 돌려주고 백그라운드에서 만든다.
 * 같은 여행으로 여러 번(동시에도) 불러도 OpenAI 는 한 번, 항목은 한 벌만 생겨야 한다.
 */
describe('체크리스트 생성 멱등성 (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);

  let owner: TestUser;
  let tripId: bigint;
  /** 백그라운드 생성 작업을 모아 두었다가 끝날 때까지 기다린다. */
  let background: Promise<void>[] = [];
  let ipSeq = 0;
  /** 생성 API 는 IP 당 분당 5회 제한이라, 테스트마다 다른 IP 로 보낸다. */
  const freshIp = () => `198.51.100.${++ipSeq}`;

  beforeAll(async () => {
    ctx = await createE2eApp();
    const service = ctx.app.get(ChecklistsService);
    const original = service.generateForTripBackground.bind(service);
    jest.spyOn(service, 'generateForTripBackground').mockImplementation((id: bigint) => {
      const p = original(id);
      background.push(p);
      return p;
    });
  });

  beforeEach(async () => {
    await resetDb(ctx.prisma);
    ctx.openai.calls = 0;
    background = [];
    owner = await signUp(ctx.app, ctx.prisma, 'owner');
    tripId = (await createBareTrip(ctx.prisma, owner.userId)).id;
  });

  afterAll(() => ctx.app.close());

  const generate = (ip: string) =>
    http().post(`/api/checklists/generate/${tripId}`).set(owner.auth).set('CF-Connecting-IP', ip);
  const status = (ip: string) =>
    http().get(`/api/checklists/generate/${tripId}/status`).set(owner.auth).set('CF-Connecting-IP', ip);
  const activeItems = () =>
    ctx.prisma.checklistItem.findMany({ where: { checklist: { tripId }, deletedAt: null } });
  const expectNoDuplicateTitles = (items: Array<{ title: string }>) => {
    const titles = items.map((i) => i.title);
    expect(new Set(titles).size).toBe(titles.length);
  };

  it('생성 전에는 generating, 끝나면 completed 이고 템플릿+AI 항목이 저장된다', async () => {
    const ip = freshIp();
    await status(ip).expect(200, { status: 'generating' });

    const res = await generate(ip).expect(202);
    expect(res.body).toEqual({ status: 'generating' });
    await Promise.all(background);

    await status(ip).expect(200, { status: 'completed' });
    const items = await activeItems();
    expect(items.some((i) => i.source === 'template')).toBe(true);
    expect(items.some((i) => i.source === 'llm')).toBe(true);
    expect(ctx.openai.calls).toBe(1);
  });

  it('끝난 뒤 다시 불러도 OpenAI 를 다시 부르지 않고 항목도 늘지 않는다', async () => {
    const ip = freshIp();
    await generate(ip).expect(202);
    await Promise.all(background);
    const firstCount = (await activeItems()).length;

    await generate(ip).expect(202);
    await generate(ip).expect(202);
    await Promise.all(background);

    expect(ctx.openai.calls).toBe(1);
    expect((await activeItems()).length).toBe(firstCount);
    expect(await ctx.prisma.checklist.count({ where: { tripId } })).toBe(1);
  });

  it('동시에 3번 불러도 OpenAI 는 1번, 항목은 중복 없이 한 벌', async () => {
    const ip = freshIp();
    await Promise.all([generate(ip).expect(202), generate(ip).expect(202), generate(ip).expect(202)]);
    await Promise.all(background);

    const items = await activeItems();
    expectNoDuplicateTitles(items);
    expect(await ctx.prisma.checklist.count({ where: { tripId } })).toBe(1);
    expect(ctx.openai.calls).toBe(1);
  });

  it('서버가 2대라 동시에 저장해도 항목은 중복 없이 한 벌 (DB 잠금)', async () => {
    // 항목을 다 지운 체크리스트처럼, 행은 있고 항목만 없는 경우가 가장 겹치기 쉽다.
    await ctx.prisma.checklist.create({ data: { tripId, generatedBy: 'template' } });
    const second = await createE2eApp();
    try {
      const secondService = second.app.get(ChecklistsService);
      const callOn = (target: E2eContext) =>
        api(target.app)
          .post(`/api/checklists/generate/${tripId}`)
          .set(owner.auth)
          .set('CF-Connecting-IP', freshIp());
      const secondBackground: Promise<void>[] = [];
      const original = secondService.generateForTripBackground.bind(secondService);
      jest.spyOn(secondService, 'generateForTripBackground').mockImplementation((id: bigint) => {
        const p = original(id);
        secondBackground.push(p);
        return p;
      });

      await Promise.all([callOn(ctx).expect(202), callOn(second).expect(202)]);
      await Promise.all([...background, ...secondBackground]);

      const items = await activeItems();
      expect(items.length).toBeGreaterThan(0);
      expectNoDuplicateTitles(items);
      expect(await ctx.prisma.checklist.count({ where: { tripId } })).toBe(1);
    } finally {
      await second.app.close();
    }
  });
});
