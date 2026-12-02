import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { resolveClientIp } from '../http/client-ip';

/**
 * 기본 ThrottlerGuard 는 `req.ip` 로 버킷을 나눈다.
 * 프록시 뒤에서는 그 값이 프록시 주소라 전 사용자가 버킷 하나를 공유하게 되므로,
 * 실제 클라이언트 IP(`resolveClientIp`)로 나눈다.
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  private static readonly logger = new Logger('ClientIpThrottlerGuard');
  private static sourceLogged = false;

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const { ip, source } = resolveClientIp(req as Parameters<typeof resolveClientIp>[0]);
    if (!ClientIpThrottlerGuard.sourceLogged) {
      // 배포 직후 어느 헤더로 IP 를 잡는지 한 번만 남긴다 (IP 값 자체는 남기지 않음).
      ClientIpThrottlerGuard.sourceLogged = true;
      ClientIpThrottlerGuard.logger.log(`rate-limit tracker source=${source}`);
    }
    return ip;
  }
}
