import { CanActivate, createParamDecorator, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException, ForbiddenException, SetMetadata } from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {TeamAccess} from './team-access.js';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import type { ServerResponse } from 'node:http';

export interface Identity { id: string; email: string; initialName: string; owner?:boolean; teamEnabled?:boolean; status?:string; passwordSignInAt?:number; signInRequired?:boolean }
export const AllowUnapproved=()=>SetMetadata('allowUnapproved',true);
interface AuthRequest { headers: { authorization?: string }; identity?: Identity }

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): Identity =>
  context.switchToHttp().getRequest<AuthRequest>().identity!);

@Injectable()
export class SupabaseIdentity {
  constructor(private readonly config: ConfigService) {}

  async verify(token: string): Promise<Identity> {
    const project = this.config.get<string>('SUPABASE_URL')?.replace(/\/+$/, '');
    const key = this.config.get<string>('SUPABASE_PUBLISHABLE_KEY');
    if (!project?.startsWith('https://') || !key) throw new ServiceUnavailableException('Authentication configuration unavailable.');
    const issuer = project + '/auth/v1';
    let claims;
    try {
      const parts = token.split('.');
      if (parts.length !== 3 || !parts[2]) throw new Error();
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch { throw new UnauthorizedException(); }
    const now = Date.now() / 1000;
    if (!claims || !Number.isFinite(claims.exp) || claims.exp <= now || claims.iss !== issuer ||
        !(Array.isArray(claims.aud) ? claims.aud.includes('authenticated') : claims.aud === 'authenticated') ||
        claims.role !== 'authenticated' || !isUUID(claims.sub) || (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now))) {
      throw new UnauthorizedException();
    }
    // Only the configured Auth server can authenticate the bearer. Never follow token-supplied URLs.
    let response: Response;
    try {
      response = await fetch(issuer + '/user', { redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { apikey: key, Authorization: 'Bearer ' + token } });
    } catch { throw new ServiceUnavailableException('Authentication service unavailable.'); }
    if (response.status >= 500 || response.status === 429) throw new ServiceUnavailableException('Authentication service unavailable.');
    if (!response.ok) throw new UnauthorizedException();
    const user = await response.json().catch(() => { throw new ServiceUnavailableException('Invalid authentication service response.'); });
    if (user?.id !== claims.sub) throw new UnauthorizedException();
    if (!user.email_confirmed_at || !user.email || user.is_anonymous) throw new ForbiddenException('Verify your email to continue.');
    const name = user.user_metadata?.full_name;
    const methods:unknown[]=Array.isArray(claims.amr)?claims.amr:[];
    const passwordSignInAt=methods.reduce<number>((latest,method)=>{
      const item=method as {method?:unknown;timestamp?:unknown}|null;
      return item?.method==='password'&&typeof item.timestamp==='number'&&Number.isFinite(item.timestamp)?Math.max(latest,item.timestamp):latest;
    },0);
    return { id: user.id, email: user.email, initialName: typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : 'Farm operator',passwordSignInAt };
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: SupabaseIdentity,private readonly team:TeamAccess,private readonly reflector:Reflector) {}
  async canActivate(context: ExecutionContext) {
    context.switchToHttp().getResponse<ServerResponse>().setHeader('Cache-Control', 'no-store');
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException();
    req.identity = await this.auth.verify(match[1]);
    const account=await this.team.account(req.identity);
    if(account) {
      Object.assign(req.identity,account,{teamEnabled:true});
      if((account.status!=='approved'||account.signInRequired)&&!this.reflector.get('allowUnapproved',context.getHandler())) {
        throw new ForbiddenException('This account does not have approved access.');
      }
    }
    return true;
  }
}
