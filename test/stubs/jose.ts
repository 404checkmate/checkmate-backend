/**
 * `jose` 는 ESM 전용이라 ts-jest(CommonJS)에서 바로 불러올 수 없다.
 * e2e 는 SUPABASE_URL 을 비워 ES256(JWKS) 경로를 쓰지 않으므로, 호출되면 실패하는 대역으로 충분하다.
 */
export function createRemoteJWKSet(): () => never {
  return () => {
    throw new Error('[e2e] jose is stubbed');
  };
}

export async function jwtVerify(): Promise<never> {
  throw new Error('[e2e] jose is stubbed');
}
