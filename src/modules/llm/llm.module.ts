import { Module } from '@nestjs/common';
import { LlmService } from './llm.service';
import { OpenaiService } from './openai.service';

// HTTP 컨트롤러 없음: 체크리스트 생성은 ChecklistsController 가 권한 확인 후 LlmService 를 호출한다.
@Module({
  providers: [LlmService, OpenaiService],
  exports: [LlmService, OpenaiService],
})
export class LlmModule {}
