import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import {IsIn} from 'class-validator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { ActivityInput, CropTypeInput, CycleInput, SeasonInput } from './planning.dto.js';
import { PlanningService } from './planning.service.js';
class Progress { @IsIn(['in_progress','completed']) status!:'in_progress'|'completed'; }

@ApiTags('Farm planning')
@ApiBearerAuth()
@UseGuards(AuthGuard, FarmMembershipGuard)
@Controller('farms/:farmId')
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}

  @Get('crops') @RequireFarm('readFields')
  crops(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.planning.crops(user, farmId);
  }

  @Get('activities') @RequireFarm('scopedTasks')
  schedule(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.planning.schedule(user, farmId);
  }

  @Get('activities/:id') @RequireFarm('scopedTasks')
  activityById(@CurrentUser() user: Identity,@Param('farmId') farmId: string,@Param('id',ParseUUIDPipe) id: string) {
    return this.planning.activityById(user,farmId,id);
  }

  @Get('operations-summary') @RequireFarm('readFields')
  summary(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.planning.summary(user, farmId);
  }
  @Patch('activities/:id/progress') @RequireFarm('scopedTasks')
  progress(@CurrentUser() user:Identity,@Param('farmId') farm:string,@Param('id',ParseUUIDPipe) id:string,@Body() body:Progress) {
    return this.planning.progress(user,farm,id,body.status);
  }

  @Post('crop-types') @RequireFarm('manageOperations')
  createCropType(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() body: CropTypeInput) {
    return this.planning.cropType(user, farmId, body);
  }

  @Put('crop-types/:id') @RequireFarm('manageOperations')
  updateCropType(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('id', ParseUUIDPipe) id: string, @Body() body: CropTypeInput) {
    return this.planning.cropType(user, farmId, body, id);
  }

  @Delete('crop-types/:id') @HttpCode(204) @RequireFarm('manageOperations')
  removeCropType(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.planning.remove(user, farmId, 'crop_types', id);
  }

  @Post('seasons') @RequireFarm('manageOperations')
  createSeason(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() body: SeasonInput) {
    return this.planning.season(user, farmId, body);
  }

  @Put('seasons/:id') @RequireFarm('manageOperations')
  updateSeason(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('id', ParseUUIDPipe) id: string, @Body() body: SeasonInput) {
    return this.planning.season(user, farmId, body, id);
  }

  @Delete('seasons/:id') @HttpCode(204) @RequireFarm('manageOperations')
  removeSeason(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.planning.remove(user, farmId, 'growing_seasons', id);
  }

  @Post('crop-cycles') @RequireFarm('manageOperations')
  createCycle(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() body: CycleInput) {
    return this.planning.cycle(user, farmId, body);
  }

  @Put('crop-cycles/:id') @RequireFarm('manageOperations')
  updateCycle(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('id', ParseUUIDPipe) id: string, @Body() body: CycleInput) {
    return this.planning.cycle(user, farmId, body, id);
  }

  @Delete('crop-cycles/:id') @HttpCode(204) @RequireFarm('manageOperations')
  removeCycle(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.planning.remove(user, farmId, 'crop_cycles', id);
  }

  @Post('activities') @RequireFarm('manageOperations')
  createActivity(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() body: ActivityInput) {
    return this.planning.activity(user, farmId, body);
  }

  @Put('activities/:id') @RequireFarm('manageOperations')
  updateActivity(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('id', ParseUUIDPipe) id: string, @Body() body: ActivityInput) {
    return this.planning.activity(user, farmId, body, id);
  }

  @Delete('activities/:id') @HttpCode(204) @RequireFarm('manageOperations')
  removeActivity(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.planning.remove(user, farmId, 'activities', id);
  }
}
