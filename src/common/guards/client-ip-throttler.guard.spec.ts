import { Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerModuleOptions, ThrottlerStorage } from '@nestjs/throttler';
import { ClientIpThrottlerGuard } from './client-ip-throttler.guard';

class TestableGuard extends ClientIpThrottlerGuard {
  track(req: Record<string, unknown>) {
    return this.getTracker(req);
  }
}

describe('ClientIpThrottlerGuard', () => {
  let guard: TestableGuard;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    guard = new TestableGuard(
      [] as ThrottlerModuleOptions,
      {} as ThrottlerStorage,
      new Reflector(),
    );
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => logSpy.mockRestore());

  const internalHealthCheck = { headers: {}, ip: '10.0.0.5', route: { path: '/api/health' } };
  const userRequest = (ip: string) => ({
    headers: { 'cf-connecting-ip': ip },
    ip: '10.0.0.5',
    route: { path: '/api/trips/:id' },
    path: '/api/trips/123',
  });

  it('출처마다 처음 한 번씩 로그를 남긴다 — 헬스체크가 먼저 와도 사용자 요청 출처가 따로 찍힌다', async () => {
    await guard.track(internalHealthCheck);
    await guard.track(internalHealthCheck);
    await guard.track(userRequest('203.0.113.7'));
    await guard.track(userRequest('203.0.113.8'));

    expect(logSpy.mock.calls.map(([msg]) => msg)).toEqual([
      'rate-limit tracker source=req.ip path=/api/health',
      'rate-limit tracker source=cf-connecting-ip path=/api/trips/:id',
    ]);
  });

  it('로그에는 IP 값과 실제 경로 파라미터 값이 남지 않는다', async () => {
    await guard.track(userRequest('203.0.113.7'));

    const msg = String(logSpy.mock.calls[0][0]);
    expect(msg).not.toContain('203.0.113.7');
    expect(msg).not.toContain('/api/trips/123');
  });

  it('버킷 키로는 실제 클라이언트 IP 를 쓴다', async () => {
    await expect(guard.track(userRequest('203.0.113.7'))).resolves.toBe('203.0.113.7');
    await expect(guard.track(internalHealthCheck)).resolves.toBe('10.0.0.5');
  });
});
