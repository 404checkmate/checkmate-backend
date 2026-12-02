import { SetMetadata } from '@nestjs/common';

export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';

/**
 * 비로그인도 허용하되, 유효한 Bearer 토큰이 있으면 `request.user` 를 채운다.
 * 토큰이 없거나 검증에 실패해도 401 을 내지 않고 비로그인으로 통과시킨다.
 * 예: 지표 이벤트 수집 — 게스트 이벤트도 받되, 로그인 사용자의 userId 는 토큰에서만 가져온다.
 */
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
