import { api, createE2eApp, E2eContext } from './helpers/app';
import { resetDb } from './helpers/db';

/** 프론트(buildContextInputFromPlan)가 실제로 보내는 모양. */
const body = (over: Record<string, unknown> = {}) => ({
  destination: '일본 (도쿄)',
  durationDays: 5,
  tripStart: '2026-12-10',
  companions: ['혼자'],
  purposes: ['힐링', '맛집 탐방'],
  ...over,
});

describe('게스트 체크리스트 생성 POST /api/checklists/generate-from-context (e2e)', () => {
  let ctx: E2eContext;
  const send = (payload: unknown) =>
    api(ctx.app).post('/api/checklists/generate-from-context').send(payload as object);

  beforeAll(async () => {
    ctx = await createE2eApp();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    ctx.openai.calls = 0;
  });
  afterAll(() => ctx.app.close());

  it('로그인 없이 정상 요청이면 200, OpenAI 는 1번', async () => {
    await send(body()).expect(200);
    expect(ctx.openai.calls).toBe(1);
  });

  it.each([
    ['tripStart 가 빈 문자열', { tripStart: '' }],
    ['tripStart 가 시각까지 있는 ISO 형식', { tripStart: '2026-12-10T00:00:00.000Z' }],
    ['companions·purposes 가 빈 배열', { companions: [], purposes: [] }],
  ])('%s → 200 (기존 클라이언트 호환)', async (_name, over) => {
    await send(body({ destination: `호환 ${_name}`, ...over })).expect(200);
  });

  describe('너무 긴 값은 OpenAI 를 부르기 전에 400', () => {
    it.each([
      ['destination 201자', { destination: '가'.repeat(201) }],
      ['companions 한 항목 31자', { companions: ['가'.repeat(31)] }],
      ['purposes 한 항목 31자', { purposes: ['힐링', '가'.repeat(31)] }],
      ['companions 11개', { companions: Array.from({ length: 11 }, (_, i) => `동행${i}`) }],
      ['purposes 11개', { purposes: Array.from({ length: 11 }, (_, i) => `목적${i}`) }],
      ['tripStart 31자', { tripStart: `2026-12-10${'x'.repeat(21)}` }],
      ['tripStart 가 날짜가 아님', { tripStart: 'next friday' }],
      ['season 21자', { season: '가'.repeat(21) }],
    ])('%s → 400', async (_name, over) => {
      await send(body(over)).expect(400);
      expect(ctx.openai.calls).toBe(0);
    });
  });
});
