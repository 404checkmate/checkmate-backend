import { BadRequestException, Body, Controller, HttpCode, ParseArrayPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { AnalyticsService } from './analytics.service';
import { IngestEventDto } from './dto/ingest-event.dto';

/** 한 번에 받는 이벤트 수 상한. 프론트는 5개 단위로 보내고, 이탈 시 남은 큐를 한 번에 보낸다. */
const MAX_EVENTS_PER_REQUEST = 50;

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /**
   * 사용자 행동 이벤트 수집.
   *
   *   POST /api/analytics/events     Body: Event[]
   *
   * - 비로그인도 받는다(게스트 퍼널). 로그인 사용자는 Bearer 토큰으로 userId 를 확인한다.
   * - sendBeacon(페이지 이탈) 경로는 헤더를 못 붙이므로, 토큰 없이 온 userId 는
   *   같은 세션에서 이미 토큰으로 확인된 경우에만 인정한다 (AnalyticsService.ingestFromClient).
   */
  @Post('events')
  @OptionalAuth()
  @HttpCode(202)
  ingest(
    @CurrentUser() user: AuthUser | undefined,
    @Body(new ParseArrayPipe({ items: IngestEventDto, whitelist: true, forbidNonWhitelisted: true }))
    events: IngestEventDto[],
  ) {
    if (events.length > MAX_EVENTS_PER_REQUEST) {
      throw new BadRequestException(`한 번에 최대 ${MAX_EVENTS_PER_REQUEST}개까지 보낼 수 있습니다.`);
    }
    return this.analytics.ingestFromClient(events, user?.userId ?? null);
  }
}
