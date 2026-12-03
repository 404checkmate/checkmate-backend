import { api, createE2eApp, E2eContext } from './helpers/app';
import { resetDb, signUp, TestUser } from './helpers/db';

/**
 * 여행 상세·후보 조회는 Prisma include 한 번 대신 관계별 동시 조회로 바꿨다 (QA C2 속도).
 * 응답 모양과 순서가 예전과 같은지 본다.
 */
describe('여행 생성·상세·후보 응답 (e2e)', () => {
  let ctx: E2eContext;
  const http = () => api(ctx.app);
  let owner: TestUser;

  const body = {
    countryCode: 'JP',
    title: '도쿄 여행',
    tripStart: '2027-01-10',
    tripEnd: '2027-01-13',
    bookingStatus: 'booked',
    status: 'planning',
    // orderIndex 를 일부러 뒤집어 보냄 — 응답은 orderIndex 순이어야 한다
    cities: [
      { cityIata: 'NRT', orderIndex: 1, isAutoSynced: false },
      { customCityName: '하코네', orderIndex: 0, isAutoSynced: false },
    ],
    flights: [
      {
        direction: 'departure',
        flightNo: 'KE701',
        airline: '대한항공',
        departureIata: 'ICN',
        arrivalIata: 'NRT',
        departAt: '2027-01-10T09:00:00.000Z',
        arriveAt: '2027-01-10T11:30:00.000Z',
      },
    ],
    companions: [{ companionCode: 'friends', hasPet: true }],
    travelStyles: [{ styleCode: 'foodie' }, { styleCode: 'shopping' }],
  };

  type Row = { id: string };
  /** 정렬 기준이 없는 관계(동반자·스타일·항공편)는 id 순으로 맞춰 비교 */
  const normalize = (t: Record<string, unknown>) => {
    const byId = (rows: unknown) => [...(rows as Row[])].sort((a, b) => Number(a.id) - Number(b.id));
    return {
      ...t,
      companions: byId(t.companions),
      travelStyles: byId(t.travelStyles),
      flights: byId(t.flights),
    };
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
  });

  beforeEach(async () => {
    await resetDb(ctx.prisma);
    owner = await signUp(ctx.app, ctx.prisma, 'owner');
  });

  afterAll(() => ctx.app.close());

  const createTrip = async () => {
    const res = await http().post('/api/trips').set(owner.auth).send(body).expect(201);
    return res.body as Record<string, unknown> & { id: string };
  };

  it('생성 응답은 상세 조회 응답과 같고, 관계가 모두 들어 있다', async () => {
    const created = await createTrip();
    const fetched = await http().get(`/api/trips/${created.id}`).set(owner.auth).expect(200);

    expect(normalize(created)).toEqual(normalize(fetched.body));
    expect(created).toMatchObject({
      title: '도쿄 여행',
      country: { code: 'JP' },
      cities: [
        { orderIndex: 0, cityId: null, customCityName: '하코네', city: null },
        { orderIndex: 1, customCityName: null, city: { iataCode: 'NRT', nameEn: 'Tokyo' } },
      ],
      flights: [{ flightNo: 'KE701', departureIata: 'ICN', arrivalIata: 'NRT' }],
      companions: [{ hasPet: true, companionType: { code: 'friends' } }],
      checklist: null,
    });
    const styles = (created.travelStyles as Array<{ travelStyle: { code: string } }>)
      .map((s) => s.travelStyle.code)
      .sort();
    expect(styles).toEqual(['foodie', 'shopping']);
  });

  it('잘못된 코드가 하나라도 있으면 400 이고 여행은 만들어지지 않는다', async () => {
    for (const bad of [
      { countryCode: 'ZZ' },
      { companions: [{ companionCode: 'nobody' }] },
      { travelStyles: [{ styleCode: 'nope' }] },
      { cities: [{ cityIata: 'ZZZ', orderIndex: 0 }] },
    ]) {
      await http()
        .post('/api/trips')
        .set(owner.auth)
        .send({ ...body, ...bad })
        .expect(400);
    }
    expect(await ctx.prisma.trip.count()).toBe(0);
  });

  it('삭제한 여행은 상세 조회가 404', async () => {
    const created = await createTrip();
    await http().delete(`/api/trips/${created.id}`).set(owner.auth).expect(200);
    await http().get(`/api/trips/${created.id}`).set(owner.auth).expect(404);
  });

  it('후보 조회: 생성 전엔 404, 생성 후엔 여행 맥락·항목·카테고리 순 섹션', async () => {
    const created = await createTrip();
    const tripId = BigInt(created.id);
    await http().get(`/api/checklists/by-trip/${created.id}/candidates`).set(owner.auth).expect(404);

    const [essentials, clothing] = await Promise.all([
      ctx.prisma.checklistCategory.findUniqueOrThrow({ where: { code: 'essentials' } }),
      ctx.prisma.checklistCategory.findUniqueOrThrow({ where: { code: 'clothing' } }),
    ]);
    const checklist = await ctx.prisma.checklist.create({ data: { tripId, generatedBy: 'template' } });
    const item = (title: string, categoryId: bigint, orderIndex: number) => ({
      checklistId: checklist.id,
      categoryId,
      title,
      prepType: 'item' as const,
      baggageType: 'carry_on' as const,
      source: 'template' as const,
      orderIndex,
      isSelected: true,
    });
    // 카테고리 순서(필수 1 → 옷 2)와 항목 순서를 엇갈리게
    await ctx.prisma.checklistItem.createMany({
      data: [item('패딩', clothing.id, 0), item('여권', essentials.id, 1)],
    });

    const res = await http()
      .get(`/api/checklists/by-trip/${created.id}/candidates`)
      .set(owner.auth)
      .expect(200);

    expect(res.body.context).toEqual({
      destination: '일본 (하코네, 도쿄)',
      durationDays: 4,
      season: expect.any(String),
      travelMonth: 1,
      companions: ['친구', '반려동물'],
      purposes: expect.arrayContaining(['맛집 탐방', '쇼핑']),
    });
    expect(res.body.items.map((i: { title: string }) => i.title)).toEqual(['패딩', '여권']);
    expect(
      res.body.sections.map((s: { categoryCode: string; items: Array<{ title: string }> }) => [
        s.categoryCode,
        s.items.map((i) => i.title),
      ]),
    ).toEqual([
      ['essentials', ['여권']],
      ['clothing', ['패딩']],
    ]);
    expect(res.body.summary).toMatchObject({ total: 2, fromTemplate: 2, cacheStatus: 'db-cached' });
  });
});
