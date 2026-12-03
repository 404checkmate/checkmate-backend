import { api } from './app';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../../src/infra/prisma/prisma.service';
import { bearer, tokenFor } from './auth';
import { clearSocialLoginUserIdCache } from '../../src/modules/users/users.service';

/** seed 로 채우는 기준 데이터 테이블. 테스트 사이에 비우지 않는다. */
const MASTER_TABLES = new Set([
  '_prisma_migrations',
  'countries',
  'cities',
  'checklist_categories',
  'checklist_item_templates',
  'travel_styles',
  'companion_types',
]);

/** 사용자·여행·지표 등 테스트가 만든 데이터를 모두 지운다 (기준 데이터는 유지). */
export async function resetDb(prisma: PrismaService): Promise<void> {
  // 인증 가드의 userId 캐시도 비운다 — 안 그러면 다음 테스트가 지워진 사용자 id 로 인증된다
  clearSocialLoginUserIdCache();
  const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  const tables = rows.map((r) => r.tablename).filter((t) => !MASTER_TABLES.has(t));
  if (tables.length === 0) return;
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map((t) => `"public"."${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

export interface TestUser {
  sub: string;
  token: string;
  userId: bigint;
  auth: { Authorization: string };
}

/** 토큰으로 인증 요청을 한 번 보내 JIT 프로비저닝을 거친 사용자를 만든다. */
export async function signUp(
  app: INestApplication,
  prisma: PrismaService,
  sub: string,
): Promise<TestUser> {
  const token = tokenFor(sub);
  await api(app).get('/api/trips').set(bearer(token)).expect(200);
  const link = await prisma.userAuthProvider.findUniqueOrThrow({
    where: { provider_providerUserId: { provider: 'google', providerUserId: sub } },
  });
  return { sub, token, userId: link.userId, auth: bearer(token) };
}

/** 소유자 1명의 여행 + 체크리스트 + 항목 1개. */
export async function createTripWithItem(prisma: PrismaService, ownerId: bigint) {
  const country = await prisma.country.findFirstOrThrow({ orderBy: { id: 'asc' } });
  const category = await prisma.checklistCategory.findFirstOrThrow({ orderBy: { id: 'asc' } });
  const trip = await prisma.trip.create({
    data: {
      userId: ownerId,
      countryId: country.id,
      title: 'e2e 여행',
      tripStart: new Date('2027-01-10'),
      tripEnd: new Date('2027-01-14'),
      bookingStatus: 'booked',
    },
  });
  const checklist = await prisma.checklist.create({
    data: { tripId: trip.id, generatedBy: 'template' },
  });
  const item = await prisma.checklistItem.create({
    data: {
      checklistId: checklist.id,
      categoryId: category.id,
      title: '여권',
      prepType: 'item',
      baggageType: 'carry_on',
      source: 'template',
      orderIndex: 0,
      isSelected: true,
    },
  });
  return { trip, checklist, item };
}

/** 여행만 만든다 (체크리스트 없음) — 생성 흐름 테스트용. */
export async function createBareTrip(prisma: PrismaService, ownerId: bigint) {
  const country = await prisma.country.findFirstOrThrow({ orderBy: { id: 'asc' } });
  return prisma.trip.create({
    data: {
      userId: ownerId,
      countryId: country.id,
      title: 'e2e 생성 테스트',
      tripStart: new Date('2027-02-01'),
      tripEnd: new Date('2027-02-05'),
      bookingStatus: 'booked',
    },
  });
}
