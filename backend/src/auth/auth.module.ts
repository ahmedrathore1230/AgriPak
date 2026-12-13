import { Body, Controller, Get, Header, Injectable, Module, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { DatabaseModule, ApplicationDatabase } from '../database/database.module.js';
import { AllowUnapproved, AuthGuard, CurrentUser, SupabaseIdentity } from './identity.js';
import type { Identity } from './identity.js';
import {TeamAccess} from './team-access.js';
import {TeamController} from './team.controller.js';
import {TeamMail} from './team-mail.js';

export class ProfileDto {
  @ApiProperty() @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) displayName!: string;
}

@Injectable()
export class Profiles {
  async ensure(db: EntityManager, user: Identity) {
    await db.query('INSERT INTO agripak.user_profiles(id, display_name) VALUES ($1,$2) ON CONFLICT(id) DO NOTHING', [user.id, user.initialName]);
  }
  async read(db: EntityManager, user: Identity) {
    await this.ensure(db, user);
    const [row] = await db.query('SELECT id, display_name AS "displayName" FROM agripak.user_profiles WHERE id=$1', [user.id]);
    return { ...row, email:user.email,...(user.teamEnabled?{status:user.status,owner:user.owner,managed:true,signInRequired:user.signInRequired}:{}) };
  }
}

@ApiTags('Account')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('auth')
class AccountController {
  constructor(private readonly database: ApplicationDatabase, private readonly profiles: Profiles) {}
  @Get('me') @AllowUnapproved() @Header('Cache-Control', 'no-store')
  me(@CurrentUser() user: Identity) {
    return this.database.run(db => this.profiles.read(db, user));
  }
  @Patch('profile') @Header('Cache-Control', 'no-store')
  edit(@CurrentUser() user: Identity, @Body() data: ProfileDto) {
    return this.database.run(async db => {
      await this.profiles.ensure(db, user);
      await db.query('UPDATE agripak.user_profiles SET display_name=$2 WHERE id=$1', [user.id, data.displayName]);
      return this.profiles.read(db,user);
    });
  }
}

@Module({ imports: [DatabaseModule], controllers: [AccountController,TeamController], providers: [AuthGuard, SupabaseIdentity, Profiles,TeamAccess,TeamMail], exports: [AuthGuard, SupabaseIdentity, Profiles,TeamAccess] })
export class AuthModule {}
