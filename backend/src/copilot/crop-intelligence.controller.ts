
import {Body,Controller,Get,Param,ParseUUIDPipe,Post,Res,UploadedFiles,UseGuards,UseInterceptors} from '@nestjs/common';
import {FilesInterceptor} from '@nestjs/platform-express';
import {Header} from '@nestjs/common';
import {ApiBearerAuth,ApiTags} from '@nestjs/swagger';
import {Type} from 'class-transformer';
import {IsIn,IsInt,IsISO8601,IsNumber,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min} from 'class-validator';
import type {ServerResponse} from 'node:http';
import {AuthGuard,CurrentUser} from '../auth/identity.js';
import type {Identity} from '../auth/identity.js';
import {CropIntelligence} from './crop-intelligence.service.js';
import {cropUploadLimits} from './crop-images.js';
import type {CropUpload} from './crop-images.js';
import {yieldUnits} from './yield-model.js';
import type {YieldUnit} from './yield-model.js';

class DiseaseInput {
  @IsUUID() fieldId!:string;
  @IsOptional() @IsUUID() cycleId?:string;
  @IsOptional() @IsString() @MaxLength(1200) symptoms?:string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(0) @Max(365) durationDays?:number;
  @IsOptional() @Type(()=>Number) @IsNumber() @Min(0) @Max(100) affectedPercent?:number;
}
class PredictionInput {
  @IsUUID() fieldId!:string;
  @IsUUID() cycleId!:string;
  @IsOptional() @IsISO8601({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) from?:string;
  @IsOptional() @IsISO8601({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) to?:string;
  @IsOptional() @IsNumber() @Min(.0001) @Max(100000) baseline?:number;
  @IsOptional() @IsIn(Object.keys(yieldUnits)) baselineUnit?:YieldUnit;
  @IsOptional() @IsNumber() @Min(0) @Max(100000000) price?:number;
  @IsOptional() @IsIn(Object.keys(yieldUnits)) priceUnit?:YieldUnit;
  @IsOptional() @IsNumber() @Min(-100) @Max(500) changePercent?:number;
  @IsOptional() @IsNumber() @Min(.0001) @Max(1000000) cultivatedAcres?:number;
}

@ApiTags('Crop intelligence')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('copilot/crop/:farm')
export class CropIntelligenceController {
  constructor(private readonly intelligence:CropIntelligence) {}

  @Get('options')
  @Header('Cache-Control','no-store')
  options(@CurrentUser() user:Identity,@Param('farm',ParseUUIDPipe) farm:string) {
    return this.intelligence.options(user,farm);
  }

  @Get('disease')
  @Header('Cache-Control','no-store')
  diseaseHistory(@CurrentUser() user:Identity,@Param('farm',ParseUUIDPipe) farm:string) {
    return this.intelligence.history(user,farm,'disease');
  }

  @Post('disease')
  @UseInterceptors(FilesInterceptor('images',3,cropUploadLimits))
  disease(@CurrentUser() user:Identity,@Param('farm',ParseUUIDPipe) farm:string,@Body() input:DiseaseInput,
    @UploadedFiles() files:CropUpload[],@Res({passthrough:true}) response:ServerResponse) {
    const abort=new AbortController();
    response.once('close',()=>abort.abort());
    return this.intelligence.diagnosis(user,farm,input,files??[],AbortSignal.any([AbortSignal.timeout(35000),abort.signal]),true);
  }

  @Get('yield')
  @Header('Cache-Control','no-store')
  yieldHistory(@CurrentUser() user:Identity,@Param('farm',ParseUUIDPipe) farm:string) {
    return this.intelligence.history(user,farm,'yield');
  }

  @Post('yield')
  predict(@CurrentUser() user:Identity,@Param('farm',ParseUUIDPipe) farm:string,@Body() input:PredictionInput) {
    return this.intelligence.predict(user,farm,input,true);
  }
}
