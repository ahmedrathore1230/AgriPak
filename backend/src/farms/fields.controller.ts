import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNumber, IsObject, IsString, Length, Max, Min, ValidateIf } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess, FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { measureField } from './field-boundary.js';

const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
class FieldInput {
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined)
  @trim @IsString() @Length(1, 120) name?: string;
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined)
  @IsNumber() @Min(0.0001) @Max(99_999_999.9999) areaHa?: number;
  @ApiPropertyOptional({ type: String, nullable: true }) @ValidateIf((_, value) => value != null)
  @trim @IsString() @Length(1, 500) soilNotes?: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true }) @ValidateIf((_, value) => value != null)
  @IsObject() boundary?: object | null;
}

const columns = 'id, farm_id AS "farmId", name, area_ha::float8 AS "areaHa", soil_notes AS "soilNotes", boundary_geojson AS boundary';
function translateFieldError(error: unknown): never {
  const failure = error as { constraint?: string; detail?: string };
  if (failure?.constraint === 'field_boundary_occupancy') {
    throw new ConflictException(`This boundary overlaps land registered by ${failure.detail ?? 'another farm'}.`);
  }
  if (failure?.constraint === 'field_boundary_geometry') throw new BadRequestException('Invalid field boundary.');
  if ((error as {code?: string})?.code === '23505') throw new ConflictException('This farm already has a field with that name.');
  if ((error as {code?: string})?.code === '23503') throw new ConflictException('This field has linked records and cannot be deleted.');
  throw error;
}

@ApiTags('Fields')
@ApiBearerAuth()
@UseGuards(AuthGuard, FarmMembershipGuard)
@Controller('farms/:farmId/fields')
export class FieldsController {
  constructor(private readonly database: ApplicationDatabase, private readonly access: FarmAccess) {}

  @Get() @RequireFarm('readFields')
  list(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.database.run(async db => {
      const role=await this.access.require(db, farmId, user.id, 'readFields');
      const fields=await this.access.fieldScope(db,farmId,user.id,role);
      return db.query(`SELECT ${columns} FROM agripak.fields WHERE farm_id=$1 AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY name,id`, [farmId,fields]);
    });
  }

  @Get(':fieldId') @RequireFarm('readFields')
  detail(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('fieldId', ParseUUIDPipe) fieldId: string) {
    return this.database.run(async db => {
      const role=await this.access.require(db, farmId, user.id, 'readFields');
      const fields=await this.access.fieldScope(db,farmId,user.id,role);
      if(fields&&!fields.includes(fieldId))throw new NotFoundException('Field unavailable.');
      const [field] = await db.query(`SELECT ${columns} FROM agripak.fields WHERE farm_id=$1 AND id=$2`, [farmId, fieldId]);
      if (!field) throw new NotFoundException('Field unavailable.');
      return field;
    });
  }

  @Post() @RequireFarm('manageOperations')
  create(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() input: FieldInput) {
    return this.save(user, farmId, input);
  }

  @Patch(':fieldId') @RequireFarm('manageOperations')
  update(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('fieldId', ParseUUIDPipe) fieldId: string, @Body() input: FieldInput) {
    return this.save(user, farmId, input, fieldId);
  }

  private save(user: Identity, farmId: string, input: FieldInput, fieldId?: string) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageOperations');
      const [current] = fieldId
        ? await db.query(`SELECT ${columns} FROM agripak.fields WHERE farm_id=$1 AND id=$2 FOR UPDATE`, [farmId, fieldId])
        : [];
      if (fieldId && !current) throw new NotFoundException('Field unavailable.');

      const name = input.name ?? current?.name;
      const measured = input.boundary ? measureField(input.boundary) : null;
      const boundary = input.boundary === undefined ? current?.boundary ?? null : measured?.boundary ?? null;
      const areaHa = measured?.areaHa ?? (boundary ? current?.areaHa : input.areaHa ?? current?.areaHa);
      const soilNotes = input.soilNotes === undefined ? current?.soilNotes ?? null : input.soilNotes;
      if (!name || !areaHa) throw new BadRequestException('Enter a field name and a positive area, or draw a boundary.');

      try {
        const values = [farmId, name, areaHa, soilNotes, boundary === null ? null : JSON.stringify(boundary)];
        const [field] = fieldId
          ? await db.query(`WITH changed AS (UPDATE agripak.fields SET name=$2,area_ha=$3,soil_notes=$4,boundary_geojson=$5::jsonb
              WHERE farm_id=$1 AND id=$6 RETURNING ${columns}) SELECT * FROM changed`, [...values, fieldId])
          : await db.query(`INSERT INTO agripak.fields(farm_id,name,area_ha,soil_notes,boundary_geojson)
              VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING ${columns}`, values);
        return field;
      } catch (error) { translateFieldError(error); }
    });
  }

  @Delete(':fieldId') @HttpCode(204) @RequireFarm('manageOperations')
  remove(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('fieldId', ParseUUIDPipe) fieldId: string) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageOperations');
      // SELECT output shape is stable across pg and the disposable test database.
      try {
        const [result] = await db.query(`WITH removed AS (
          DELETE FROM agripak.fields WHERE farm_id=$1 AND id=$2 RETURNING id
        ) SELECT count(*)::int AS count FROM removed`, [farmId, fieldId]);
        if (!result.count) throw new NotFoundException('Field unavailable.');
      } catch (error) { translateFieldError(error); }
    });
  }
}
