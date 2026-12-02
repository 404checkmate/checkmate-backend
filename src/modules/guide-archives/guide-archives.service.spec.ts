import { ForbiddenException } from '@nestjs/common';
import { GuideArchivesService } from './guide-archives.service';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { TripAccessService } from '../trips/trip-access.service';

describe('GuideArchivesService.listByTrip 권한', () => {
  it('남의 여행이면 403 이고 아카이브를 읽지 않는다', async () => {
    const findMany = jest.fn();
    const prisma = { guideArchive: { findMany } } as unknown as PrismaService;
    const tripAccess = {
      assertTripAccess: jest.fn().mockRejectedValue(new ForbiddenException()),
    } as unknown as TripAccessService;
    const service = new GuideArchivesService(prisma, tripAccess);

    await expect(service.listByTrip(1n, 7n)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tripAccess.assertTripAccess).toHaveBeenCalledWith(1n, 7n, 'view');
    expect(findMany).not.toHaveBeenCalled();
  });

  it('권한이 있으면 목록을 돌려준다', async () => {
    const prisma = { guideArchive: { findMany: jest.fn().mockResolvedValue([]) } } as unknown as PrismaService;
    const tripAccess = { assertTripAccess: jest.fn().mockResolvedValue({}) } as unknown as TripAccessService;
    const service = new GuideArchivesService(prisma, tripAccess);
    await expect(service.listByTrip(1n, 7n)).resolves.toEqual({ tripId: '1', archives: [] });
  });
});
