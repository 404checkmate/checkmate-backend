import { resolveClientIp } from './client-ip';

describe('resolveClientIp', () => {
  it('Cloudflare 가 넣어준 CF-Connecting-IP 를 우선한다', () => {
    expect(
      resolveClientIp({ headers: { 'cf-connecting-ip': ' 203.0.113.7 ' }, ip: '10.0.0.1' }),
    ).toEqual({ ip: '203.0.113.7', source: 'cf-connecting-ip' });
  });

  it('위조 가능한 X-Forwarded-For 는 쓰지 않는다', () => {
    expect(
      resolveClientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, ip: '10.0.0.1' }),
    ).toEqual({ ip: '10.0.0.1', source: 'req.ip' });
  });

  it('헤더가 없으면 req.ip 로 폴백한다', () => {
    expect(resolveClientIp({ headers: {}, ip: '::1' })).toEqual({ ip: '::1', source: 'req.ip' });
    expect(resolveClientIp({})).toEqual({ ip: 'unknown', source: 'req.ip' });
  });
});
