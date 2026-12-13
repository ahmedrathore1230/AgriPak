import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { ProductionFinanceService } from './production-finance.service.js';
import { BudgetAction, BudgetInput, FinanceFilter, HarvestInput, LoanInput, PaymentInput, SaleInput, TransactionInput } from './production-finance.dto.js';

@ApiTags('Harvest and finances')
@ApiBearerAuth()
@UseGuards(AuthGuard,FarmMembershipGuard)
@Controller('farms/:farmId')
export class ProductionFinanceController {
  constructor(private readonly service:ProductionFinanceService) {}

  @Get('harvests') @RequireFarm('readFields')
  harvests(@CurrentUser() user:Identity,@Param('farmId') farm:string) {
    return this.service.harvests(user,farm);
  }

  @Post('harvests') @RequireFarm('recordField')
  harvest(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Body() body:HarvestInput) {
    return this.service.harvest(user,farm,body);
  }

  @Put('harvests/:id') @RequireFarm('manageOperations')
  editHarvest(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:HarvestInput) {
    return this.service.harvest(user,farm,body,id);
  }

  @Post('harvests/:id/sales') @RequireFarm('manageFinances')
  sale(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:SaleInput) {
    return this.service.sale(user,farm,id,body);
  }

  @Get('finances') @RequireFarm('manageFinances')
  snapshot(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Query() filter:FinanceFilter) {
    return this.service.snapshot(user,farm,filter);
  }

  @Get('finances/fields/:id') @RequireFarm('manageFinances')
  field(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string) {
    return this.service.fieldDetails(user,farm,id);
  }

  @Post('finances/transactions') @RequireFarm('manageFinances')
  transaction(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Body() body:TransactionInput) {
    return this.service.transaction(user,farm,body);
  }

  @Post('finances/transactions/:id/settle') @RequireFarm('manageFinances')
  settle(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string) {
    return this.service.settle(user,farm,id);
  }

  @Post('finances/budgets') @RequireFarm('manageOperations')
  budget(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Body() body:BudgetInput) {
    return this.service.budget(user,farm,body);
  }

  @Post('finances/budgets/:id/actions') @RequireFarm('manageFinances')
  budgetAction(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:BudgetAction) {
    return this.service.budgetAction(user,farm,id,body);
  }

  @Post('finances/loans') @RequireFarm('manageFinances')
  loan(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Body() body:LoanInput) {
    return this.service.loan(user,farm,body);
  }

  @Post('finances/installments/:id/payments') @RequireFarm('manageFinances')
  payment(@CurrentUser() user:Identity,@Param('farmId') farm:string,
    @Param('id',ParseUUIDPipe) id:string, @Body() body:PaymentInput) {
    return this.service.payment(user,farm,id,body);
  }
}
@ApiTags('Harvest and finances')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('finances')
export class ConsolidatedFinancesController {
  constructor(private readonly service:ProductionFinanceService) {}

  @Get()
  snapshot(@CurrentUser() user:Identity,@Query() filter:FinanceFilter) {
    return this.service.snapshot(user,undefined,filter);
  }
}
