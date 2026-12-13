import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { ApplicationDatabase } from '../database/database.module.js';

export type Role = 'owner' | 'manager' | 'worker' | 'viewer' | 'accountant' | 'supervisor';
const permissions = {
  read: ['owner', 'manager', 'worker', 'viewer', 'accountant'],
  readFields: ['owner', 'manager', 'worker', 'viewer', 'accountant', 'supervisor'],
  manageOperations: ['owner', 'manager'],
  recordField: ['owner','manager','supervisor'],
  manageFinances: ['owner', 'accountant'],
  approveBudget: ['owner'],
  manageMembers: ['owner'],
  deleteFarm: ['owner'],
  assignedTasks: ['owner', 'manager', 'worker'],
  scopedTasks: ['owner', 'manager', 'worker', 'supervisor'],
  reviewRequests: ['owner','manager','worker','supervisor','accountant'],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof permissions;
export const RequireFarm = (permission: Permission) => SetMetadata('farmPermission', permission);

@Injectable()
export class FarmAccess {
  async fieldScope(db:EntityManager,farmId:string,userId:string,role:Role):Promise<string[]|null> {
    if(role!=='supervisor')return null;
    const rows=await db.query('SELECT field_id FROM agripak.team_fields WHERE farm_id=$1 AND user_id=$2',[farmId,userId]);
    return rows.map((row:{field_id:string})=>row.field_id);
  }
  async require(db: EntityManager, farmId: string, userId: string, permission: Permission): Promise<Role> {
    const [membership] = await db.query(
      'SELECT role FROM agripak.farm_memberships WHERE farm_id=$1 AND user_id=$2 FOR SHARE', [farmId, userId]);
    if (!membership) throw new NotFoundException('Farm unavailable.');
    const allowed: readonly Role[] = permissions[permission];
    if (!allowed.includes(membership.role)) throw new ForbiddenException('Your farm role does not permit this action.');
    return membership.role;
  }
}

@Injectable()
export class FarmMembershipGuard implements CanActivate {
  constructor(private readonly db: ApplicationDatabase, private readonly access: FarmAccess, private readonly reflector: Reflector) {}
  async canActivate(context: ExecutionContext) {
    const { params, identity } = context.switchToHttp().getRequest();
    if (!isUUID(params.farmId)) throw new BadRequestException('Invalid farm ID.');
    const permission = this.reflector.get<Permission>('farmPermission', context.getHandler());
    if (!permission) throw new ForbiddenException();
    await this.db.run(manager => this.access.require(manager, params.farmId, identity.id, permission));
    return true;
  }
}
