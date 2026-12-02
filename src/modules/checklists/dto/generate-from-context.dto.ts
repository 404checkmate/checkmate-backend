import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** companions / purposes 한 항목 최대 길이. 실제 값은 마스터 라벨("혼자", "맛집 탐방" 등)이라 충분. */
const CONTEXT_LABEL_MAX = 30;

/**
 * POST /api/checklists/generate-from-context 의 요청 바디.
 *
 * - `destination` 은 프롬프트에 그대로 삽입되므로 자연어(예: "베트남 (다낭, 호이안)") 로 보내도 OK.
 * - `durationDays` 는 여행 일수(1 이상).
 * - `season` 이 비어 있으면 서버가 tripStart(있을 경우) 기반으로 추정.
 * - `companions` / `purposes` 는 선택값(빈 배열 허용).
 * - 로그인 없이 호출되고 값이 LLM 프롬프트에 들어가므로, 모든 문자열에 길이 상한을 둔다(비용 남용 방지).
 */
export class GenerateFromContextDto {
  @IsString()
  @Length(1, 200)
  destination!: string;

  @IsInt()
  @Min(1)
  @Max(365)
  durationDays!: number;

  @IsOptional()
  @IsString()
  @Length(0, 20)
  season?: string;

  /** YYYY-MM-DD — season 이 비어 있을 때 서버 추정용 (선택) */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Matches(/^$|^\d{4}-\d{2}-\d{2}/, { message: 'tripStart must start with YYYY-MM-DD' })
  tripStart?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(CONTEXT_LABEL_MAX, { each: true })
  companions?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(CONTEXT_LABEL_MAX, { each: true })
  purposes?: string[];
}
