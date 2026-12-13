import {
  Controller, Get, Header, Module, ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { ApplicationDatabase, DatabaseModule } from './database.module.js';
import { migrationNames } from './data-source.js';

@ApiTags('Health')
@Controller('ready')
class ReadinessController {
  constructor(private readonly database: ApplicationDatabase) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ description: 'The database is reachable and all required migrations are applied.' })
  @ApiServiceUnavailableResponse({ description: 'The database or required schema is unavailable.' })
  async readiness() {
    try {
      const [row] = await this.database.run(db => db.query(
        'SELECT count(DISTINCT name)::int AS count FROM agripak.schema_migrations WHERE name = ANY($1::text[])', [migrationNames],
      ));
      if (row.count !== migrationNames.length) throw new ServiceUnavailableException();
    } catch {
      throw new ServiceUnavailableException({ application: 'AgriPak', status: 'unavailable' });
    }
    return { application: 'AgriPak', status: 'ready' };
  }
}

@Module({ imports: [DatabaseModule], controllers: [ReadinessController] })
export class ReadinessModule {}
