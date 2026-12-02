import { api, createE2eApp, E2eContext } from './helpers/app';
import { createBareTrip, resetDb, signUp, TestUser } from './helpers/db';

/**
 * 요청 제한은 접속자(IP)마다 따로 센다. Render 앞단의 Cloudflare 가 넣는 CF-Connecting-IP 가 기준이고,
 * 클라이언트가 마음대로 넣을 수 있는 X-Forwarded-For 로는 제한을 피할 수 없어야 한다.
 */
describe('요청 제한 (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);
  let owner: TestUser;
  let tripId: bigint;

  beforeAll(async () => {
    ctx = await createE2eApp();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    owner = await signUp(ctx.app, ctx.prisma, 'owner');
    tripId = (await createBareTrip(ctx.prisma, owner.userId)).id;
  });
  afterAll(async () => {
    // 백그라운드 생성이 끝난 뒤 닫도록 잠깐 기다린다.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await ctx.app.close();
  });

  const generate = (headers: Record<string, string>) =>
    http().post(`/api/checklists/generate/${tripId}`).set(owner.auth).set(headers);

  it('한 IP 가 한도(분당 5회)를 넘으면 429, 다른 IP 는 영향받지 않는다', async () => {
    const a = { 'CF-Connecting-IP': '203.0.113.10' };
    for (let i = 0; i < 5; i++) await generate(a).expect(202);
    await generate(a).expect(429);

    await generate({ 'CF-Connecting-IP': '203.0.113.20' }).expect(202);
  });

  it('X-Forwarded-For 를 바꿔 보내도 같은 접속자로 센다', async () => {
    const cf = '203.0.113.30';
    for (let i = 0; i < 5; i++) {
      await generate({ 'CF-Connecting-IP': cf, 'X-Forwarded-For': `10.0.0.${i}` }).expect(202);
    }
    await generate({ 'CF-Connecting-IP': cf, 'X-Forwarded-For': '10.0.0.99' }).expect(429);
  });
});
