import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ClientIpSource, resolveClientIp } from '../http/client-ip';

/**
 * 기본 ThrottlerGuard 는 `req.ip` 로 버킷을 나눈다.
 * 프록시 뒤에서는 그 값이 프록시 주소라 전 사용자가 버킷 하나를 공유하게 되므로,
 * 실제 클라이언트 IP(`resolveClientIp`)로 나눈다.
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  private static readonly logger = new Logger('ClientIpThrottlerGuard');
  private readonly loggedSources = new Set<ClientIpSource>();

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const { ip, source } = resolveClientIp(req as Parameters<typeof resolveClientIp>[0]);
    if (!this.loggedSources.has(source)) {
      // 출처마다 처음 한 번씩만 남긴다 (IP 값 자체는 남기지 않음).
      // 부팅 직후 첫 요청은 Cloudflare 를 거치지 않는 Render 내부 헬스체크(/api/health)라
      // 항상 source=req.ip 가 먼저 찍힌다. 사용자 요청이 들어오면 source=cf-connecting-ip 가 이어서 찍혀야 정상.
      this.loggedSources.add(source);
      ClientIpThrottlerGuard.logger.log(
        `rate-limit tracker source=${source} path=${routePath(req)}`,
      );
    }
    return ip;
  }
}

/** 쿼리스트링·경로 파라미터 값이 로그에 남지 않도록 라우트 패턴(`/api/trips/:id`)을 쓴다. */
function routePath(req: Record<string, unknown>): string {
  const route = req.route as { path?: unknown } | undefined;
  if (typeof route?.path === 'string') return route.path;
  return typeof req.path === 'string' ? req.path : 'unknown';
}
