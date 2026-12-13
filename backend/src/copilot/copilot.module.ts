
import { Body,Controller,Delete,Get,Header,HttpCode,HttpException,Module,Param,ParseUUIDPipe,Patch,Post,Query,Res,UploadedFiles,UseGuards,UseInterceptors } from '@nestjs/common';
import {FilesInterceptor} from '@nestjs/platform-express';
import { ApiBearerAuth,ApiTags } from '@nestjs/swagger';
import { IsBoolean,IsOptional,IsString,IsUUID,Length,MaxLength } from 'class-validator';
import type { ServerResponse } from 'node:http';
import { AuthModule } from '../auth/auth.module.js';
import { AuthGuard,CurrentUser } from '../auth/identity.js';
import type { Identity } from '../auth/identity.js';
import { DatabaseModule } from '../database/database.module.js';
import { FarmsModule } from '../farms/farms.module.js';
import { CopilotService } from './copilot.service.js';
import { GeminiProvider } from './gemini-provider.js';
import { ReadTools } from './read-tools.js';
import {CropIntelligence} from './crop-intelligence.service.js';
import {CropIntelligenceController} from './crop-intelligence.controller.js';
import {cropUploadLimits} from './crop-images.js';
import type {CropUpload} from './crop-images.js';

class CreateChat {
  @IsOptional() @IsUUID() farmId?:string;
  @IsOptional() @IsString() @MaxLength(32) page?:string;
}
class SearchChats { @IsOptional() @IsString() @MaxLength(100) search?:string }
class RenameChat { @IsString() @Length(1,100) title!:string }
class Generate {
  @IsOptional() @IsString() @Length(1,2200) text?:string;
  @IsOptional() @IsBoolean() regenerate?:boolean;
  @IsOptional() @IsString() @MaxLength(32) page?:string;
}
@ApiTags('AgriPak Copilot')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('copilot/conversations')
export class CopilotController {
  constructor(private readonly copilot:CopilotService) {}
  @Get() @Header('Cache-Control','no-store')
  list(@CurrentUser() user:Identity,@Query() query:SearchChats) {return this.copilot.list(user,query.search);}
  @Post() @Header('Cache-Control','no-store')
  create(@CurrentUser() user:Identity,@Body() body:CreateChat) {return this.copilot.create(user,body.farmId,body.page);}
  @Get(':id') @Header('Cache-Control','no-store')
  read(@CurrentUser() user:Identity,@Param('id',ParseUUIDPipe) id:string) {return this.copilot.read(user,id);}
  @Patch(':id') @HttpCode(204)
  rename(@CurrentUser() user:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() body:RenameChat) {return this.copilot.rename(user,id,body.title);}
  @Delete(':id') @HttpCode(204)
  remove(@CurrentUser() user:Identity,@Param('id',ParseUUIDPipe) id:string) {return this.copilot.remove(user,id);}
  @Post(':id/stream')
  @UseInterceptors(FilesInterceptor('images',3,cropUploadLimits))
  async stream(@CurrentUser() user:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() body:Generate,@Res() res:ServerResponse,
    @UploadedFiles() files?:CropUpload[]) {
    const abort=new AbortController();
    res.once('close',()=>abort.abort());
    const send=(event:unknown)=>{
      if(abort.signal.aborted) return;
      if(!res.headersSent) {
        res.statusCode=200;res.setHeader('Content-Type','application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control','no-store');res.setHeader('X-Accel-Buffering','no');
      }
      res.write(JSON.stringify(event)+'\n');
    };
    try {await this.copilot.answer(user,id,body,abort.signal,send,files);}
    catch(error) {
      if(abort.signal.aborted) return;
      if(!res.headersSent) throw error;
      send({type:'error',message:error instanceof HttpException?error.message:'Copilot could not complete this response.'});
    }
    if(!abort.signal.aborted) res.end();
  }
}

@Module({imports:[DatabaseModule,AuthModule,FarmsModule],controllers:[CopilotController,CropIntelligenceController],providers:[CopilotService,GeminiProvider,ReadTools,CropIntelligence]})
export class CopilotModule {}
