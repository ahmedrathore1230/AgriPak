
import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FunctionCallingConfigMode,GoogleGenAI,Type } from '@google/genai';
import type { Content } from '@google/genai';
import { assistantPrompt,classificationPrompt } from './copilot-policy.js';
import { tools,validateIntent } from './grounding-model.js';
import type { Intent,Tool } from './grounding-model.js';
import {inputLimits,scenarioKinds} from './scenario.js';
import {assessmentSchema,parseAssessment,visionInstructions} from './crop-images.js';

export const defaultModel='gemini-3.5-flash-lite';
export type Turn={role:'user'|'assistant';content:string};
export type Classification={decision:'allow'|'decline'|'unsafe';language:'en'|'ur'|'roman';intent?:Intent};
const string={type:'string'};
const classifierSchema={type:'object',required:['decision','language'],properties:{
  decision:{type:'string',enum:['allow','decline','unsafe']},language:{type:'string',enum:['en','ur','roman']},
  intent:{type:'object',properties:{tool:{type:'string',enum:tools},farms:{type:'array',items:string,maxItems:12},all:{type:'boolean'},
    field:string,crop:string,equipment:string,from:string,to:string,metric:{type:'string',enum:['summary','revenue','expenses','profit']},
    chart:{type:'string',enum:['bar','line','pie']},amount:{type:'number'},percentage:{type:'number'},
    businessFocus:{type:'string',enum:['costs','growth','crop','land','harvest','inventory','risk','budget','plan']},
    yieldInputs:{type:'object',properties:{baseline:{type:'number'},baselineUnit:{type:'string',enum:['kg','tonne','maund']},
      price:{type:'number'},priceUnit:{type:'string',enum:['kg','tonne','maund']},changePercent:{type:'number'}}},
    scenario:{type:'object',required:['kind'],properties:{kind:{type:'string',enum:scenarioKinds},percent:{type:'number'},
      ...Object.fromEntries(Object.keys(inputLimits).map(key=>[key,{type:'number'}]))}}}},
}};
const statusOf=(error:unknown)=>Number((error as {status?:number})?.status);
export function providerError(error:unknown) {
  if(error instanceof HttpException) return error;
  const status=statusOf(error);
  if(status===429) return new HttpException('Gemini quota is temporarily unavailable. Try again later.',429);
  if(status===401||status===403||status===404) return new ServiceUnavailableException('The configured Gemini model is unavailable.');
  return new ServiceUnavailableException('Copilot could not complete the response. Please try again.');
}
@Injectable()
export class GeminiProvider {
  constructor(private readonly config:ConfigService) {}
  private client() {
    const apiKey=this.config.get<string>('GEMINI_API_KEY')?.trim();
    if(!apiKey) throw new ServiceUnavailableException('Gemini is not configured on the server.');
    return new GoogleGenAI({apiKey,apiVersion:'v1beta'});
  }
  private model() { return this.config.get<string>('GEMINI_MODEL')?.trim() || defaultModel; }
  async assess(images:Buffer[],observation:string,signal:AbortSignal) {
    const model=this.config.get<string>('GEMINI_VISION_MODEL')?.trim() || this.model();
    const ai=this.client();
    try {
      const response=await this.retry(()=>ai.models.generateContent({model,contents:[{role:'user',parts:[
        {text:observation},...images.map(image=>({inlineData:{data:image.toString('base64'),mimeType:'image/jpeg'}})),
      ]}],config:{systemInstruction:visionInstructions,responseMimeType:'application/json',responseJsonSchema:assessmentSchema,
        temperature:.1,maxOutputTokens:1200,abortSignal:signal}}),signal);
      return {model,assessment:parseAssessment(JSON.parse(response.text??'null'))};
    } catch(error) {throw providerError(error);}
  }

  private async retry<T>(invoke:()=>Promise<T>,signal:AbortSignal) {
    try { return await invoke(); }
    catch(error) {
      if(signal.aborted || ![500,502,503,504].includes(statusOf(error))) throw error;
      await new Promise(resolve=>setTimeout(resolve,400));
      signal.throwIfAborted();
      return invoke();
    }
  }
  async classify(turns:Turn[],signal:AbortSignal):Promise<Classification> {
    const ai=this.client();
    const input=JSON.stringify(turns.slice(-5).map(turn=>({role:turn.role,content:turn.content.slice(-1500)})));
    const result=await this.retry(()=>ai.models.generateContent({model:this.model(),contents:input,config:{
      systemInstruction:classificationPrompt+'\nCurrent calendar date in Pakistan: '+new Date(Date.now()+5*3600000).toISOString().slice(0,10),
      temperature:0,maxOutputTokens:420,responseMimeType:'application/json',responseJsonSchema:classifierSchema,abortSignal:signal,
    }}),signal);
    let parsed:Classification;
    try {parsed=JSON.parse(result.text ?? '') as Classification;} catch {throw new ServiceUnavailableException('Copilot could not verify the question scope.');}
    if(!['allow','decline','unsafe'].includes(parsed?.decision)||!['en','ur','roman'].includes(parsed?.language)) {
      throw new ServiceUnavailableException('Copilot could not verify the question scope.');
    }
    return {...parsed,intent:validateIntent(parsed.intent)};
  }
  async selectTool(expected:Tool,signal:AbortSignal):Promise<Tool> {
    const result=await this.retry(()=>this.client().models.generateContent({model:this.model(),contents:
      'Route the validated read-only report intent to the matching function: '+expected,config:{
      tools:[{functionDeclarations:[{name:'read_'+expected,description:'Read authorized '+expected+' reporting data.',
        parameters:{type:Type.OBJECT,properties:{}}}]}],
      toolConfig:{functionCallingConfig:{mode:FunctionCallingConfigMode.ANY}},temperature:0,maxOutputTokens:200,abortSignal:signal,
    }}),signal);
    const call=result.functionCalls?.[0];
    if(result.functionCalls?.length!==1||call?.name!=='read_'+expected||Object.keys(call.args??{}).length) {
      throw new ServiceUnavailableException('Copilot could not validate the reporting tool.');
    }
    return expected;
  }
  async stream(turns:Turn[],context:string,signal:AbortSignal) {
    const ai=this.client();
    const contents:Content[]=turns.map(turn=>({role:turn.role==='assistant'?'model':'user',parts:[{text:turn.content}]}));
    // Database tools can be introduced here only after an application-side authorization check.
    return this.retry(()=>ai.models.generateContentStream({model:this.model(),contents,config:{
      systemInstruction:assistantPrompt+'\nWorkspace context: '+context, maxOutputTokens:1200,temperature:.35,abortSignal:signal,
    }}),signal);
  }
}
