import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { TripsService } from './trips.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDto } from './dto/update-trip.dto';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';

@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  /**
   * 내 여행 목록. 사용자는 항상 토큰에서만 정한다.
   * 프론트가 아직 `?userId=` 를 붙여 보내지만 무시한다 — 예전엔 토큰에 userId 가 없을 때
   * 쿼리 값을 대신 써서, users 행이 없는 토큰(예: 이메일 가입)으로 남의 목록을 볼 수 있었다.
   */
  @Get()
  list(@CurrentUser() user: AuthUser | undefined) {
    return this.trips.listByUser(this.requireUserId(user));
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser | undefined,
  ) {
    const userId = this.requireUserId(user);
    return this.trips.findOne(BigInt(id), userId);
  }

  /**
   * 여행 계획 생성. `userId` 는 항상 JWT 의 `req.user.userId` 로 덮어써서
   * 바디에 들어온 값은 무시한다 (다른 사람 userId 로 생성 방지).
   */
  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthUser | undefined,
    @Body() dto: CreateTripDto,
  ) {
    if (!user) throw new UnauthorizedException('No session');
    if (user.userId == null) {
      throw new BadRequestException(
        'JIT 프로비저닝이 아직 안 된 세션입니다. 소셜 로그인 후 다시 시도하세요.',
      );
    }
    const authoritative: CreateTripDto = {
      ...dto,
      userId: Number(user.userId),
    };
    return this.trips.create(authoritative);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTripDto,
    @CurrentUser() user: AuthUser | undefined,
  ) {
    const userId = this.requireUserId(user);
    return this.trips.update(BigInt(id), userId, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  remove(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const userId = this.requireUserId(user);
    return this.trips.softDelete(BigInt(id), userId);
  }

  private requireUserId(user: AuthUser | undefined): bigint {
    if (!user) throw new UnauthorizedException('No session');
    if (user.userId == null) {
      throw new BadRequestException('JIT 프로비저닝이 아직 안 된 세션입니다.');
    }
    return user.userId;
  }
}
