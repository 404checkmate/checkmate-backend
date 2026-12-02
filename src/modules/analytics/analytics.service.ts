import { Injectable } from '@nestjs/common';
import { Prisma, UserEventType } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { IngestEventDto } from './dto/ingest-event.dto';

/** 클라이언트 시계가 앞서 있는 정도를 이만큼까지 허용하고, 넘으면 서버 시각으로 맞춘다. */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

export interface IngestEventInput {
  userId?: bigint | null;
  tripId?: bigint | null;
  itemId?: bigint | null;
  sessionId: string;
  eventType: UserEventType;
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}

/**
 * 사용자 행동 이벤트 수집.
 * 배치 삽입 가능하도록 배열 버전을 함께 제공한다.
 * 프론트 `utils/analyticsTracker.js` 가 배치로 보낸다 (POST /api/analytics/events).
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 프론트에서 온 이벤트 배치를 저장한다.
   *
   * - userId: 토큰이 있으면 토큰의 userId. 토큰이 없으면(sendBeacon 등) 클라이언트가 보낸 userId 를
   *   같은 sessionId 로 이미 그 userId 가 저장된 경우에만 인정한다. 그 행들은 토큰으로 확인된 것이라
   *   남의 세션 ID(무작위 UUID)를 모르면 다른 사람 이름으로 이벤트를 넣을 수 없다.
   * - tripId/itemId: 존재하지 않는 ID 는 null 로 바꾼다 (FK 위반으로 배치 전체가 500 나는 것 방지).
   * - occurredAt: 미래 시각은 서버 시각으로 맞춘다.
   */
  async ingestFromClient(events: IngestEventDto[], tokenUserId: bigint | null) {
    if (events.length === 0) return { count: 0 };

    const verifiedClaims = tokenUserId === null ? await this.verifySessionClaims(events) : null;
    const resolveUserId = (e: IngestEventDto): bigint | null => {
      if (tokenUserId !== null) return tokenUserId;
      if (!e.userId) return null;
      return verifiedClaims!.has(`${e.sessionId}:${e.userId}`) ? BigInt(e.userId) : null;
    };

    const uniq = (ids: (string | null | undefined)[]) =>
      [...new Set(ids.filter((v): v is string => !!v))].map((v) => BigInt(v));
    const tripIds = uniq(events.map((e) => e.tripId));
    const itemIds = uniq(events.map((e) => e.itemId));
    const [trips, items] = await Promise.all([
      tripIds.length
        ? this.prisma.trip.findMany({ where: { id: { in: tripIds } }, select: { id: true } })
        : [],
      itemIds.length
        ? this.prisma.checklistItem.findMany({ where: { id: { in: itemIds } }, select: { id: true } })
        : [],
    ]);
    const knownTrips = new Set(trips.map((t) => t.id.toString()));
    const knownItems = new Set(items.map((i) => i.id.toString()));

    const now = Date.now();
    return this.ingestMany(
      events.map((e) => {
        const at = e.occurredAt ? new Date(e.occurredAt) : undefined;
        return {
          userId: resolveUserId(e),
          tripId: e.tripId && knownTrips.has(e.tripId) ? BigInt(e.tripId) : null,
          itemId: e.itemId && knownItems.has(e.itemId) ? BigInt(e.itemId) : null,
          sessionId: e.sessionId,
          eventType: e.eventType,
          metadata: e.metadata,
          occurredAt: at && at.getTime() <= now + MAX_CLOCK_SKEW_MS ? at : new Date(now),
        };
      }),
    );
  }

  /** 토큰 없이 온 (sessionId, userId) 쌍 중 이미 저장 이력이 있는 것만 돌려준다. */
  private async verifySessionClaims(events: IngestEventDto[]): Promise<Set<string>> {
    const pairs = new Map<string, { sessionId: string; userId: bigint }>();
    for (const e of events) {
      if (e.userId) pairs.set(`${e.sessionId}:${e.userId}`, { sessionId: e.sessionId, userId: BigInt(e.userId) });
    }
    const verified = new Set<string>();
    await Promise.all(
      [...pairs].map(async ([key, { sessionId, userId }]) => {
        const seen = await this.prisma.userEvent.findFirst({
          where: { sessionId, userId },
          select: { id: true },
        });
        if (seen) verified.add(key);
      }),
    );
    return verified;
  }

  ingestOne(input: IngestEventInput) {
    return this.prisma.userEvent.create({
      data: {
        userId: input.userId ?? null,
        tripId: input.tripId ?? null,
        itemId: input.itemId ?? null,
        sessionId: input.sessionId,
        eventType: input.eventType,
        metadata:
          input.metadata === undefined || input.metadata === null
            ? Prisma.JsonNull
            : (input.metadata as Prisma.InputJsonValue),
        occurredAt: input.occurredAt ?? new Date(),
      },
    });
  }

  ingestMany(events: IngestEventInput[]) {
    if (events.length === 0) return { count: 0 };
    return this.prisma.userEvent.createMany({
      skipDuplicates: true,
      data: events.map((e) => ({
        userId: e.userId ?? null,
        tripId: e.tripId ?? null,
        itemId: e.itemId ?? null,
        sessionId: e.sessionId,
        eventType: e.eventType,
        metadata:
          e.metadata === undefined || e.metadata === null
            ? Prisma.JsonNull
            : (e.metadata as Prisma.InputJsonValue),
        occurredAt: e.occurredAt ?? new Date(),
      })),
    });
  }
}
