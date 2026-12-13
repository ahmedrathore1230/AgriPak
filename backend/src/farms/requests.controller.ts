import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { FulfillmentInput, RequestAction, RequestInput } from './requests.dto.js';
import { RequestsService } from './requests.service.js';

@ApiTags('Resource requests')
@ApiBearerAuth()
@UseGuards(AuthGuard,FarmMembershipGuard)
@Controller('farms/:farmId/requests')
export class RequestsController {
  constructor(private readonly requests:RequestsService) {}

  @Get('catalog') @RequireFarm('scopedTasks')
  catalog(@CurrentUser() user:Identity,@Param('farmId') farm:string) {
    return this.requests.catalog(user,farm);
  }

  @Get() @RequireFarm('reviewRequests')
  list(@CurrentUser() user:Identity,@Param('farmId') farm:string) {
    return this.requests.list(user,farm);
  }

  @Post() @RequireFarm('scopedTasks')
  create(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Body() body:RequestInput) {
    return this.requests.save(user,farm,body);
  }

  @Put(':id') @RequireFarm('scopedTasks')
  update(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:RequestInput) {
    return this.requests.save(user,farm,body,id);
  }

  @Post(':id/actions') @RequireFarm('scopedTasks')
  action(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:RequestAction) {
    return this.requests.action(user,farm,id,body);
  }

  @Get(':id/assets/:lineId') @RequireFarm('manageOperations')
  assets(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Param('lineId',ParseUUIDPipe) lineId:string) {
    return this.requests.assets(user,farm,id,lineId);
  }

  @Post(':id/fulfill') @RequireFarm('manageOperations')
  fulfill(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:FulfillmentInput) {
    return this.requests.fulfill(user,farm,id,body);
  }
}
