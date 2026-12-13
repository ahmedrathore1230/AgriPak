import { Body, Controller, Delete, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { BookingInput, ResourceInput, ResourceKind, StockInput } from './resource.dto.js';
import { ResourcesService } from './resources.service.js';

@ApiTags('Farm resources')
@ApiBearerAuth()
@UseGuards(AuthGuard, FarmMembershipGuard)
@Controller('farms/:farmId/resources')
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get('summary') @RequireFarm('read')
  summary(@CurrentUser() user: Identity, @Param('farmId') farm: string) {
    return this.resources.summary(user,farm);
  }

  @Get(':kind') @RequireFarm('manageOperations')
  list(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind) {
    return this.resources.list(user,farm,kind);
  }

  @Post(':kind') @RequireFarm('manageOperations')
  create(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Body() body: ResourceInput) {
    return this.resources.save(user,farm,kind,body);
  }

  @Get('workforce/:id/private') @RequireFarm('manageFinances')
  privateWorker(@CurrentUser() user: Identity, @Param('farmId') farm: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.privateWorker(user,farm,id);
  }

  @Put(':kind/:id') @RequireFarm('manageOperations')
  update(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Param('id', ParseUUIDPipe) id: string, @Body() body: ResourceInput) {
    return this.resources.save(user,farm,kind,body,id);
  }

  @Delete(':kind/:id') @HttpCode(204) @RequireFarm('manageOperations')
  remove(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.remove(user,farm,kind,id);
  }

  @Post(':kind/bookings') @RequireFarm('manageOperations')
  book(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Body() body: BookingInput) {
    return this.resources.book(user,farm,kind,body);
  }

  @Put(':kind/bookings/:id') @RequireFarm('manageOperations')
  updateBooking(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Param('id', ParseUUIDPipe) id: string, @Body() body: BookingInput) {
    return this.resources.book(user,farm,kind,body,id);
  }

  @Delete(':kind/bookings/:id') @HttpCode(204) @RequireFarm('manageOperations')
  removeBooking(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Param('kind', new ParseEnumPipe(ResourceKind)) kind: ResourceKind, @Param('id', ParseUUIDPipe) id: string) {
    return this.resources.remove(user,farm,kind,id,true);
  }

  @Post('inventory/movements') @RequireFarm('manageOperations')
  move(@CurrentUser() user: Identity, @Param('farmId') farm: string,
    @Body() body: StockInput) {
    return this.resources.move(user,farm,body);
  }
}
