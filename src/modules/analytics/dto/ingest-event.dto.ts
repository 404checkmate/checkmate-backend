import { UserEventType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsISO8601, IsObject, IsOptional, IsString, Length, Matches } from 'class-validator';

/** 숫자/문자열 ID 를 문자열로 맞춘다 (프론트는 문자열로 보내지만 숫자도 허용). */
const toIdString = ({ value }: { value: unknown }) =>
  value === null || value === undefined ? value : String(value);

/**
 * POST /api/analytics/events 의 배열 원소.
 * 필드 구성은 프론트 `utils/analyticsTracker.js` 가 보내는 형태와 같다.
 */
export class IngestEventDto {
  /**
   * 클라이언트가 주장하는 userId. 그대로 믿지 않는다.
   * 토큰이 있으면 토큰의 userId 를 쓰고, 없으면 같은 세션에서 이미 토큰으로 확인된 경우에만 인정한다.
   * (구버전 프론트가 계속 보내므로 필드 자체는 허용)
   */
  @IsOptional()
  @Transform(toIdString)
  @Matches(/^\d{1,18}$/)
  userId?: string | null;

  @IsOptional()
  @Transform(toIdString)
  @Matches(/^\d{1,18}$/)
  tripId?: string | null;

  @IsOptional()
  @Transform(toIdString)
  @Matches(/^\d{1,18}$/)
  itemId?: string | null;

  @IsString()
  @Length(1, 100)
  sessionId!: string;

  @IsEnum(UserEventType)
  eventType!: UserEventType;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;
}
