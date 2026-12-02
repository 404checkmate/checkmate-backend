import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { PrismaService } from '../../src/infra/prisma/prisma.service';
import { OpenaiService } from '../../src/modules/llm/openai.service';
import type { AdditionalItem } from '../../src/modules/llm/openai.service';

/** OpenAI 대역. 호출 횟수를 세고, 동시 요청이 겹치도록 약간 늦게 응답한다. */
export class FakeOpenai {
  calls = 0;
  delayMs = 50;
  items: AdditionalItem[] = [
    { title: 'e2e 추천: 휴대용 선풍기', category: 'ai_recommend', prep_type: 'item', baggage_type: 'carry_on' },
    { title: 'e2e 추천: 여행자 보험 확인', category: 'ai_recommend', prep_type: 'pre_departure_check', baggage_type: 'none' },
  ];

  async recommendAdditionalItems(): Promise<{ items: AdditionalItem[]; usage: { tokens: number; model: string } }> {
    this.calls += 1;
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    return { items: this.items, usage: { tokens: 42, model: 'fake-e2e' } };
  }

  async reclassifyGuideArchiveItems(): Promise<never> {
    throw new Error('[e2e] reclassifyGuideArchiveItems is not faked');
  }
}

export interface E2eContext {
  app: INestApplication<App>;
  prisma: PrismaService;
  openai: FakeOpenai;
}

/**
 * 운영과 같은 AppModule + configureApp 으로 앱을 띄운다. 바뀌는 건 OpenAI 대역뿐이다.
 * `customize` 로 provider 를 더 바꿀 수 있다.
 */
export async function createE2eApp(
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<E2eContext> {
  const openai = new FakeOpenai();
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OpenaiService)
    .useValue(openai);
  if (customize) builder = customize(builder);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    logger: process.env.E2E_LOG ? undefined : false,
  });
  configureApp(app);
  await app.init();

  return { app, prisma: app.get(PrismaService), openai };
}

let ipCounter = 0;
/** 요청마다 다른 접속자 IP (TEST-NET 이 아닌 사설 대역). */
export function nextTestIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

/**
 * supertest 래퍼. 요청 제한은 접속자 IP 기준이라, 테스트끼리 한도를 나눠 쓰지 않도록
 * 요청마다 다른 CF-Connecting-IP 를 붙인다. 요청 제한 자체를 볼 때는 `.set('CF-Connecting-IP', ...)` 로 덮어쓴다.
 */
export function api(app: INestApplication) {
  const server = app.getHttpServer();
  const withIp = (t: request.Test) => t.set('CF-Connecting-IP', nextTestIp());
  return {
    get: (url: string) => withIp(request(server).get(url)),
    post: (url: string) => withIp(request(server).post(url)),
    patch: (url: string) => withIp(request(server).patch(url)),
    delete: (url: string) => withIp(request(server).delete(url)),
  };
}
