import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsObject, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess, FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { measureField } from './field-boundary.js';

class Viewport {
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) west!: number;
  @Type(() => Number) @IsNumber() @Min(-85) @Max(85) south!: number;
  @Type(() => Number) @IsNumber() @Min(-180) @Max(180) east!: number;
  @Type(() => Number) @IsNumber() @Min(-85) @Max(85) north!: number;
  @IsOptional() @IsUUID() farmId?: string;
}

class PreviewInput {
  @IsObject() boundary!: object;
  @IsOptional() @IsUUID() fieldId?: string;
}

@ApiTags('Field occupancy')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class OccupancyController {
  constructor(private readonly db: ApplicationDatabase, private readonly access: FarmAccess) {}

  @Get('field-occupancy')
  @Header('Cache-Control', 'private, no-store')
  nearby(@CurrentUser() user: Identity, @Query() view: Viewport) {
    if (view.west >= view.east || view.south >= view.north) throw new BadRequestException('Invalid map viewport.');
    return this.db.run(async db => {
      if(user.teamEnabled&&(await db.query("SELECT 1 FROM agripak.farm_memberships WHERE user_id=$1 AND role::text='supervisor' LIMIT 1",[user.id])).length) {
        if(view.farmId)await this.access.require(db,view.farmId,user.id,'readFields');
        return {truncated:false,claims:[]};
      }
      if (view.farmId) await this.access.require(db, view.farmId, user.id, 'read');
      const rows = await db.query('SELECT * FROM agripak.nearby_occupancy($1,$2,$3,$4,$5)',
        [view.west,view.south,view.east,view.north,view.farmId ?? null]);
      return { truncated: rows.length > 500, claims: rows.slice(0, 500) };
    });
  }

  @Post('farms/:farmId/occupancy-check') @RequireFarm('manageOperations') @UseGuards(FarmMembershipGuard)
  preview(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() input: PreviewInput) {
    return this.db.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageOperations');
      if (input.fieldId) {
        const fields = await db.query('SELECT 1 FROM agripak.fields WHERE farm_id=$1 AND id=$2', [farmId,input.fieldId]);
        if (!fields.length) throw new NotFoundException('Field unavailable.');
      }
      const { boundary } = measureField(input.boundary);
      const rows = await db.query('SELECT "farmName", boundary_overlap AS overlap FROM agripak.preview_occupancy($1::jsonb,$2)',
        [JSON.stringify(boundary),input.fieldId ?? null]);
      return { conflicts: rows };
    });
  }
}
