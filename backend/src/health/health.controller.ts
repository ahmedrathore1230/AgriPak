import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    description: 'The API is operational.',
    schema: {
      type: 'object',
      required: ['application', 'status'],
      properties: {
        application: { type: 'string', example: 'AgriPak' },
        status: { type: 'string', enum: ['operational'] },
      },
    },
  })
  getHealth() {
    return { application: 'AgriPak', status: 'operational' } as const;
  }
}
