import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, ValidateIf } from 'class-validator';
import { DatabaseModule, ApplicationDatabase } from '../database/database.module.js';
import { AuthModule, Profiles } from '../auth/auth.module.js';
import { AuthGuard, CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { FarmAccess, FarmMembershipGuard, RequireFarm } from './farm-access.js';
import { FieldsController } from './fields.controller.js';
import { OccupancyController } from './occupancy.controller.js';
import { PlanningController } from './planning.controller.js';
import { PlanningService } from './planning.service.js';
import { ResourcesController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';
import { RequestsController } from './requests.controller.js';
import { RequestsService } from './requests.service.js';
import { ConsolidatedFinancesController, ProductionFinanceController } from './production-finance.controller.js';
import { ProductionFinanceService } from './production-finance.service.js';
import { NotificationsController, WeatherController } from './weather.controller.js';
import { WeatherService } from './weather.service.js';
import { WeatherCache } from './weather-cache.js';

const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
class FarmName {
  @ApiProperty() @trim @IsString() @Length(1, 120) name!: string;
}
class NewFarm extends FarmName {
  @ApiProperty() @trim @IsString() @Length(1, 100) district!: string;
  @ApiProperty() @trim @IsString() @Length(1, 100) province!: string;
}
class FarmChanges {
  @ValidateIf((_, value) => value !== undefined) @trim @IsString() @Length(1, 120) name?: string;
  @ValidateIf((_, value) => value !== undefined) @trim @IsString() @Length(1, 100) district?: string;
  @ValidateIf((_, value) => value !== undefined) @trim @IsString() @Length(1, 100) province?: string;
}
class MemberRole {
  @ApiProperty({ enum: ['manager', 'worker', 'viewer'] })
  @IsIn(['manager', 'worker', 'viewer']) role!: 'manager' | 'worker' | 'viewer';
}
class AssignmentStatus {
  @ApiProperty({ enum: ['in_progress', 'completed'] })
  @IsIn(['in_progress', 'completed']) status!: 'in_progress' | 'completed';
}

@ApiTags('Farm access')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('farms')
class FarmsController {
  constructor(private readonly database: ApplicationDatabase, private readonly profiles: Profiles, private readonly access: FarmAccess) {}

  @Get()
  list(@CurrentUser() user: Identity) {
    return this.database.run(db => db.query(`SELECT f.id,f.name,f.district,f.province,m.role,
      (SELECT count(*)::int FROM agripak.fields field WHERE farm_id=f.id ${user.teamEnabled?"AND (m.role::text<>'supervisor' OR EXISTS (SELECT FROM agripak.team_fields a WHERE (a.farm_id,a.field_id,a.user_id)=(f.id,field.id,$1)))":''}) AS "fieldCount" FROM agripak.farms f
      JOIN agripak.farm_memberships m ON m.farm_id=f.id WHERE m.user_id=$1 ORDER BY f.name,f.id`, [user.id]));
  }

  @Post()
  create(@CurrentUser() user: Identity, @Body() body: NewFarm) {
    if(user.teamEnabled&&!user.owner)throw new ForbiddenException('Only the permanent owner can create farms.');
    return this.database.run(async db => {
      await this.profiles.ensure(db, user);
      const [farm] = await db.query('INSERT INTO agripak.farms(name,district,province) VALUES ($1,$2,$3) RETURNING id,name,district,province', [body.name, body.district, body.province]);
      await db.query("INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES ($1,$2,'owner')", [farm.id, user.id]);
      return { ...farm, role: 'owner' };
    });
  }

  @Get(':farmId') @RequireFarm('readFields') @UseGuards(FarmMembershipGuard)
  detail(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.database.run(async db => {
      const role = await this.access.require(db, farmId, user.id, 'readFields');
      const [farm] = await db.query('SELECT id,name,district,province FROM agripak.farms WHERE id=$1', [farmId]);
      return { ...farm, role };
    });
  }

  @Patch(':farmId') @RequireFarm('manageOperations') @UseGuards(FarmMembershipGuard)
  update(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Body() body: FarmChanges) {
    return this.database.run(async db => {
      const role = await this.access.require(db, farmId, user.id, 'manageOperations');
      const [farm] = await db.query(`WITH changed AS (UPDATE agripak.farms SET name=COALESCE($2,name),district=COALESCE($3,district),
        province=COALESCE($4,province) WHERE id=$1 RETURNING id,name,district,province) SELECT * FROM changed`,
        [farmId, body.name ?? null, body.district ?? null, body.province ?? null]);
      return { ...farm, role };
    });
  }

  @Delete(':farmId') @HttpCode(204) @RequireFarm('deleteFarm') @UseGuards(FarmMembershipGuard)
  deleteFarm(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'deleteFarm');
      await db.query('SELECT id FROM agripak.farms WHERE id=$1 FOR UPDATE', [farmId]);
      await db.query('SELECT user_id FROM agripak.farm_memberships WHERE farm_id=$1 FOR UPDATE', [farmId]);
      const notifications = await db.query('SELECT 1 FROM agripak.notifications WHERE farm_id=$1 LIMIT 1', [farmId]);
      if (notifications.length) throw new ConflictException('This farm has linked records and cannot be deleted.');
      try {
        await db.query('DELETE FROM agripak.farm_memberships WHERE farm_id=$1', [farmId]);
        await db.query('DELETE FROM agripak.farms WHERE id=$1', [farmId]);
      } catch (error) {
        if ((error as {code?: string})?.code === '23503') throw new ConflictException('This farm has linked records and cannot be deleted.');
        throw error;
      }
    });
  }

  @Get(':farmId/members') @RequireFarm('manageMembers') @UseGuards(FarmMembershipGuard)
  members(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageMembers');
      return db.query(`SELECT m.user_id AS id,p.display_name AS "displayName",m.role FROM agripak.farm_memberships m
        JOIN agripak.user_profiles p ON p.id=m.user_id WHERE m.farm_id=$1 ORDER BY p.display_name`, [farmId]);
    });
  }

  @Put(':farmId/members/:userId') @RequireFarm('manageMembers') @UseGuards(FarmMembershipGuard)
  setRole(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('userId', ParseUUIDPipe) target: string, @Body() body: MemberRole) {
    if(user.teamEnabled)throw new ConflictException('Use Team Management to change farm access.');
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageMembers');
      const profiles = await db.query('SELECT id FROM agripak.user_profiles WHERE id=$1 FOR KEY SHARE', [target]);
      if (!profiles.length) throw new NotFoundException('Profile unavailable.');
      const rows = await db.query(`INSERT INTO agripak.farm_memberships AS m (farm_id,user_id,role) VALUES ($1,$2,$3)
        ON CONFLICT (farm_id,user_id) DO UPDATE SET role=excluded.role WHERE m.role <> 'owner' RETURNING user_id, role`, [farmId, target, body.role]);
      if (!rows.length) throw new ConflictException('Ownership cannot be changed here.');
      if (body.role === 'worker') {
        await db.query(`INSERT INTO agripak.workers (farm_id,worker_code,display_name)
          SELECT $1,'auth:' || id::text,display_name FROM agripak.user_profiles WHERE id=$2
          ON CONFLICT (farm_id,worker_code) DO NOTHING`, [farmId, target]);
      }
      return rows[0];
    });
  }

  @Get(':farmId/my-assignments') @RequireFarm('assignedTasks') @UseGuards(FarmMembershipGuard)
  myAssignments(@CurrentUser() user: Identity, @Param('farmId') farmId: string) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'assignedTasks');
      return db.query(`SELECT a.id,a.duty,a.status,a.starts_at,a.ends_at,event.kind,f.name AS field_name FROM agripak.worker_assignments a
        JOIN agripak.workers w ON (w.farm_id,w.id)=(a.farm_id,a.worker_id)
        LEFT JOIN agripak.activities event ON (event.farm_id,event.id)=(a.farm_id,a.activity_id)
        JOIN agripak.fields f ON (f.farm_id,f.id)=(a.farm_id,coalesce(event.field_id,a.field_id))
        WHERE a.farm_id=$1 AND w.worker_code=$2 AND w.active ORDER BY a.starts_at`, [farmId, 'auth:' + user.id]);
    });
  }

  @Patch(':farmId/my-assignments/:assignmentId/status') @RequireFarm('assignedTasks') @UseGuards(FarmMembershipGuard)
  updateAssignedStatus(@CurrentUser() user: Identity, @Param('farmId') farmId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string, @Body() body: AssignmentStatus) {
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'assignedTasks');
      const [assignment] = await db.query(`SELECT a.status FROM agripak.worker_assignments a
        JOIN agripak.workers w ON (w.farm_id,w.id)=(a.farm_id,a.worker_id)
        WHERE a.farm_id=$1 AND a.id=$2 AND w.worker_code=$3 AND w.active FOR UPDATE OF a FOR SHARE OF w`,
        [farmId, assignmentId, 'auth:' + user.id]);
      if (!assignment) throw new NotFoundException('Assignment unavailable.');
      const previous = body.status === 'in_progress' ? 'planned' : 'in_progress';
      if (assignment.status !== body.status && assignment.status !== previous) throw new ConflictException('Invalid task status transition.');
      await db.query('UPDATE agripak.worker_assignments SET status=$3 WHERE farm_id=$1 AND id=$2', [farmId, assignmentId, body.status]);
      return { id: assignmentId, status: body.status };
    });
  }

  @Delete(':farmId/members/:userId') @HttpCode(204) @RequireFarm('manageMembers') @UseGuards(FarmMembershipGuard)
  remove(@CurrentUser() user: Identity, @Param('farmId') farmId: string, @Param('userId', ParseUUIDPipe) target: string) {
    if(user.teamEnabled)throw new ConflictException('Use Team Management to change farm access.');
    return this.database.run(async db => {
      await this.access.require(db, farmId, user.id, 'manageMembers');
      const [member] = await db.query('SELECT role FROM agripak.farm_memberships WHERE farm_id=$1 AND user_id=$2 FOR UPDATE', [farmId, target]);
      if (!member) throw new NotFoundException('Membership unavailable.');
      if (member.role === 'owner') throw new ConflictException('Ownership cannot be changed here.');
      await db.query('DELETE FROM agripak.farm_memberships WHERE farm_id=$1 AND user_id=$2', [farmId, target]);
    });
  }
}

@Module({ imports: [AuthModule, DatabaseModule], controllers: [FarmsController, FieldsController, OccupancyController, PlanningController, ResourcesController, RequestsController, ProductionFinanceController, ConsolidatedFinancesController, WeatherController, NotificationsController], providers: [FarmAccess, FarmMembershipGuard, PlanningService, ResourcesService, RequestsService, ProductionFinanceService, WeatherService, WeatherCache], exports: [FarmAccess, FarmMembershipGuard, PlanningService,ResourcesService,RequestsService,ProductionFinanceService,WeatherService] })
export class FarmsModule {}
