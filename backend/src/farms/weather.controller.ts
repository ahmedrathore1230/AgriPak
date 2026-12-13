
import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, isUUID } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { WeatherService } from './weather.service.js';

class ReadInput { @IsBoolean() read!:boolean }
@ApiTags('Farm weather')
@ApiBearerAuth()
@UseGuards(AuthGuard,FarmMembershipGuard)
@Controller('farms/:farmId/weather')
export class WeatherController {
  constructor(private readonly service:WeatherService) {}

  @Get() @RequireFarm('readFields')
  get(@CurrentUser() user:Identity,@Param('farmId') farm:string,@Query('field') field?:string) {
    if(field!==undefined && !isUUID(field)) throw new BadRequestException('Invalid field ID.');
    return this.service.load(user,farm,field);
  }

  @Post('refresh') @RequireFarm('readFields')
  refresh(@CurrentUser() user:Identity,@Param('farmId') farm:string,@Query('field') field?:string) {
    if(field!==undefined && !isUUID(field)) throw new BadRequestException('Invalid field ID.');
    return this.service.load(user,farm,field,true);
  }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service:WeatherService) {}

  @Get()
  list(@CurrentUser() user:Identity) { return this.service.notifications(user); }

  @Patch(':id')
  update(@CurrentUser() user:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() body:ReadInput) {
    return this.service.mark(user,id,body.read);
  }
}
