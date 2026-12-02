import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ChecklistsController } from './checklists.controller';
import type { ChecklistsService } from './checklists.service';
import type { ChecklistItemService } from './checklist-item.service';
import type { TripAccessService } from '../trips/trip-access.service';

const me = { supabaseId: 's', userId: 7n, email: null, provider: 'google' as const };

function setup(access: 'ok' | 'forbidden') {
  const checklists = {
    generateForTripBackground: jest.fn().mockResolvedValue(undefined),
    loadPersistedChecklistItems: jest.fn().mockResolvedValue({ items: [{ id: 1n }] }),
  };
  const tripAccess = {
    assertTripAccess: jest.fn(() =>
      access === 'ok'
        ? Promise.resolve({ id: 1n, userId: 7n, role: 'owner' })
        : Promise.reject(new ForbiddenException('이 여행에 대한 권한이 없습니다.')),
    ),
  };
  const controller = new ChecklistsController(
    checklists as unknown as ChecklistsService,
    {} as ChecklistItemService,
    tripAccess as unknown as TripAccessService,
  );
  return { controller, checklists, tripAccess };
}

describe('ChecklistsController 생성 엔드포인트 권한', () => {
  it('내 여행이면 백그라운드 생성을 시작한다', async () => {
    const { controller, checklists, tripAccess } = setup('ok');
    await expect(controller.generate(me, 1)).resolves.toEqual({ status: 'generating' });
    expect(tripAccess.assertTripAccess).toHaveBeenCalledWith(1n, 7n);
    expect(checklists.generateForTripBackground).toHaveBeenCalledWith(1n);
  });

  it('남의 여행이면 403 이고 OpenAI 생성을 시작하지 않는다', async () => {
    const { controller, checklists } = setup('forbidden');
    await expect(controller.generate(me, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect(checklists.generateForTripBackground).not.toHaveBeenCalled();
  });

  it('세션이 없으면 401', async () => {
    const { controller, checklists } = setup('ok');
    await expect(controller.generate(undefined, 1)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(checklists.generateForTripBackground).not.toHaveBeenCalled();
  });

  it('상태 조회도 남의 여행이면 403', async () => {
    const { controller, checklists } = setup('forbidden');
    await expect(controller.getGenerateStatus(me, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect(checklists.loadPersistedChecklistItems).not.toHaveBeenCalled();
  });

  it('상태 조회: 내 여행이고 항목이 있으면 completed', async () => {
    const { controller } = setup('ok');
    await expect(controller.getGenerateStatus(me, 1)).resolves.toEqual({ status: 'completed' });
  });
});
