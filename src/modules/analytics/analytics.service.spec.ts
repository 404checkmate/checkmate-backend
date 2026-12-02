import { AnalyticsService } from './analytics.service';
import type { IngestEventDto } from './dto/ingest-event.dto';
import type { PrismaService } from '../../infra/prisma/prisma.service';

function setup(opts: { knownTrips?: bigint[]; knownItems?: bigint[]; seenPairs?: [string, bigint][] } = {}) {
  const createMany = jest.fn().mockResolvedValue({ count: 0 });
  const prisma = {
    trip: { findMany: jest.fn().mockResolvedValue((opts.knownTrips ?? []).map((id) => ({ id }))) },
    checklistItem: { findMany: jest.fn().mockResolvedValue((opts.knownItems ?? []).map((id) => ({ id }))) },
    userEvent: {
      createMany,
      findFirst: jest.fn(({ where }: { where: { sessionId: string; userId: bigint } }) =>
        Promise.resolve(
          (opts.seenPairs ?? []).some(([s, u]) => s === where.sessionId && u === where.userId) ? { id: 1n } : null,
        ),
      ),
    },
  } as unknown as PrismaService;
  const service = new AnalyticsService(prisma);
  const saved = () => (createMany.mock.calls[0][0] as { data: Record<string, unknown>[] }).data;
  return { service, saved, prisma };
}

const ev = (over: Partial<IngestEventDto> = {}): IngestEventDto => ({
  sessionId: 'sess-A',
  eventType: 'page_view',
  metadata: { _ev: 'page_view' },
  occurredAt: new Date().toISOString(),
  ...over,
});

describe('AnalyticsService.ingestFromClient', () => {
  it('토큰이 있으면 body 의 userId 대신 토큰의 userId 를 쓴다', async () => {
    const { service, saved } = setup();
    await service.ingestFromClient([ev({ userId: '999' })], 7n);
    expect(saved()[0].userId).toBe(7n);
  });

  it('토큰 없이 온 userId 는 같은 세션 이력이 없으면 버린다 (다른 사람 사칭 차단)', async () => {
    const { service, saved } = setup();
    await service.ingestFromClient([ev({ userId: '999' })], null);
    expect(saved()[0].userId).toBeNull();
  });

  it('토큰 없이 온 userId 라도 같은 세션에서 토큰으로 확인된 적 있으면 인정한다 (sendBeacon 경로)', async () => {
    const { service, saved } = setup({ seenPairs: [['sess-A', 7n]] });
    await service.ingestFromClient([ev({ userId: '7' }), ev({ sessionId: 'sess-B', userId: '7' })], null);
    expect(saved().map((r) => r.userId)).toEqual([7n, null]);
  });

  it('존재하지 않는 tripId/itemId 는 null 로 바꿔 FK 오류를 막는다', async () => {
    const { service, saved } = setup({ knownTrips: [10n], knownItems: [20n] });
    await service.ingestFromClient(
      [ev({ tripId: '10', itemId: '20' }), ev({ tripId: '11', itemId: '21' })],
      null,
    );
    expect(saved().map((r) => [r.tripId, r.itemId])).toEqual([
      [10n, 20n],
      [null, null],
    ]);
  });

  it('미래 occurredAt 은 서버 시각으로 맞추고, 과거 시각은 그대로 둔다', async () => {
    const { service, saved } = setup();
    const past = '2026-01-01T00:00:00.000Z';
    const before = Date.now();
    await service.ingestFromClient([ev({ occurredAt: '2099-01-01T00:00:00Z' }), ev({ occurredAt: past })], null);
    const [future, old] = saved().map((r) => r.occurredAt as Date);
    expect(future.getTime()).toBeGreaterThanOrEqual(before);
    expect(future.getTime()).toBeLessThan(before + 60_000);
    expect(old.toISOString()).toBe(past);
  });

  it('빈 배열이면 DB 를 건드리지 않는다', async () => {
    const { service, prisma } = setup();
    await expect(service.ingestFromClient([], null)).resolves.toEqual({ count: 0 });
    expect((prisma.userEvent.createMany as jest.Mock)).not.toHaveBeenCalled();
  });
});
