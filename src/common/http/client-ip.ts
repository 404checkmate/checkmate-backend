/**
 * 요청자의 실제 IP 를 고른다 (레이트 리밋 버킷 키 용도).
 *
 * Render 는 Cloudflare 뒤에 있어서(`server: cloudflare`, `cf-ray` 응답 헤더)
 * Express 의 `req.ip` 는 Render 프록시 주소가 되고, 모든 사용자가 같은 버킷을 나눠 쓰게 된다.
 *
 * - `CF-Connecting-IP`: Cloudflare 엣지가 접속한 클라이언트 IP 로 덮어써서 넘겨주는 헤더.
 *   클라이언트가 같은 이름으로 보내도 엣지에서 교체되므로 위조할 수 없다.
 * - `X-Forwarded-For` 는 쓰지 않는다. Render 가 클라이언트가 보낸 값을 지우지 않고 뒤에 붙이기만 해서
 *   맨 앞 값을 위조해 레이트 리밋을 우회할 수 있다.
 * - 헤더가 없으면(로컬 개발 등) `req.ip` 로 폴백한다.
 */
export type ClientIpSource = 'cf-connecting-ip' | 'req.ip';

export function resolveClientIp(req: {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}): { ip: string; source: ClientIpSource } {
  const raw = req.headers?.['cf-connecting-ip'];
  const cf = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (cf) return { ip: cf, source: 'cf-connecting-ip' };
  return { ip: req.ip ?? 'unknown', source: 'req.ip' };
}
