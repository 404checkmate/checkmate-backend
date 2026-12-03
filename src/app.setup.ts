import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

// BigInt 는 기본적으로 JSON 직렬화가 불가능하므로, 문자열로 변환하여 내보낸다.
// 프론트엔드 JS number 안전 범위(2^53) 밖으로 나갈 가능성에 대비한 방어책.
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

/**
 * 전역 prefix·보안 헤더·CORS·파이프·필터를 앱에 적용한다.
 * main.ts(운영)와 e2e 테스트가 같은 함수를 써서, 테스트가 운영과 다른 설정으로 도는 일을 막는다.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);
  const apiPrefix = config.get<string>('app.apiPrefix', 'api');
  const corsOrigin = config.get<string>('app.corsOrigin', '*');

  app.setGlobalPrefix(apiPrefix);
  app.use(helmet());

  // CORS: 프론트는 Bearer 토큰 방식이므로 쿠키를 동반하지 않는다.
  // `credentials: true` + `origin: '*'` 조합은 브라우저가 즉시 차단하므로,
  // 와일드카드일 때는 credentials 를 꺼서 "조용히 실패" 를 방지한다.
  const origins = corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const isWildcard = origins.length === 0 || origins.includes('*');
  const allowCredentials = !isWildcard;

  Logger.log(
    `CORS origin=${isWildcard ? '*' : origins.join(', ')} credentials=${allowCredentials}`,
    'Bootstrap',
  );
  if (!process.env.CORS_ORIGIN) {
    console.warn('⚠️  CORS_ORIGIN 환경변수 미설정 — 모든 오리진 허용 중 (프로덕션 위험)');
  }
  if (isWildcard && process.env.NODE_ENV === 'production') {
    Logger.warn(
      'CORS_ORIGIN=* 는 운영 환경에서 권장되지 않습니다. 실 도메인만 허용하세요.',
      'Bootstrap',
    );
  }

  app.enableCors({
    origin: isWildcard ? true : origins,
    credentials: allowCredentials,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'X-Requested-With'],
    // 프론트가 절대 URL로 교차 출처 호출하므로, 파일 다운로드 파일명을 읽으려면 명시적 노출이 필요하다.
    exposedHeaders: ['Content-Disposition'],
    // 사전 요청(preflight) 결과를 브라우저가 2시간 기억하게 한다(Chrome 상한이 2시간).
    // 없으면 5초만 기억해서, 교차 출처 + Authorization 요청마다 OPTIONS 왕복(운영 ≈0.19초)이 하나씩 더 붙었다(QA C2).
    // 브라우저는 주소별로 기억하므로 같은 주소를 다시 부를 때(폴링, 화면 재방문)에 효과가 있다.
    maxAge: 7200,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
}
