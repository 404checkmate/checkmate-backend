import { BadRequestException, ParseArrayPipe } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { IngestEventDto } from './dto/ingest-event.dto';
import type { AnalyticsService } from './analytics.service';

// 컨트롤러에 붙인 것과 같은 파이프
const pipe = new ParseArrayPipe({ items: IngestEventDto, whitelist: true, forbidNonWhitelisted: true });
const run = (body: unknown) => pipe.transform(body, { type: 'body', metatype: Array });

// 프론트 utils/analyticsTracker.js 가 실제로 보내는 형태
const frontendEvent = {
  userId: '12',
  sessionId: '3f1c2a8e-1111-4c4c-9999-0123456789ab',
  eventType: 'page_view',
  tripId: '5',
  metadata: { path: '/trips', _ev: 'page_view' },
  occurredAt: '2026-12-02T05:00:00.000Z',
};

describe('POST /analytics/events 입력 검증', () => {
  it('프론트가 보내는 형태는 통과한다', async () => {
    const [e] = (await run([frontendEvent])) as IngestEventDto[];
    expect(e).toBeInstanceOf(IngestEventDto);
    expect(e).toMatchObject({ userId: '12', tripId: '5', metadata: { _ev: 'page_view' } });
  });

  it('숫자 ID 도 문자열로 맞춰 받는다', async () => {
    const [e] = (await run([{ ...frontendEvent, userId: 12, tripId: 5 }])) as IngestEventDto[];
    expect(e).toMatchObject({ userId: '12', tripId: '5' });
  });

  it.each([
    ['숫자가 아닌 userId (예전엔 BigInt() 에서 500)', { userId: 'abc' }],
    ['없는 eventType', { eventType: 'hacked' }],
    ['빈 sessionId', { sessionId: '' }],
    ['날짜가 아닌 occurredAt', { occurredAt: 'yesterday' }],
    ['객체가 아닌 metadata', { metadata: 'x' }],
    ['모르는 필드', { isAdmin: true }],
  ])('%s 는 400', async (_label, patch) => {
    await expect(run([{ ...frontendEvent, ...patch }])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('배열이 아니면 400', async () => {
    await expect(run(frontendEvent)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('한 번에 50개를 넘으면 400', () => {
    const service = { ingestFromClient: jest.fn() } as unknown as AnalyticsService;
    const controller = new AnalyticsController(service);
    const many = Array.from({ length: 51 }, () => Object.assign(new IngestEventDto(), frontendEvent));
    expect(() => controller.ingest(undefined, many)).toThrow(BadRequestException);
    expect(service.ingestFromClient).not.toHaveBeenCalled();
  });

  it('로그인 사용자면 토큰의 userId 를 서비스에 넘긴다', () => {
    const service = { ingestFromClient: jest.fn() } as unknown as AnalyticsService;
    const controller = new AnalyticsController(service);
    const user = { supabaseId: 's', userId: 7n, email: null, provider: 'google' as const };
    controller.ingest(user, []);
    expect(service.ingestFromClient).toHaveBeenCalledWith([], 7n);
  });
});
