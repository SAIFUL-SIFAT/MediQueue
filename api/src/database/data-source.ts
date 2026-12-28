import { ConfigModule, ConfigService } from '@nestjs/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import {
  Appointment,
  AuditLog,
  Branch,
  Doctor,
  DoctorSession,
  Notification,
  User,
} from './entities/index.js';
import { InitialSchema1735380000000 } from './migrations/1735380000000-InitialSchema.js';

export function buildDataSourceOptions(
  configService: ConfigService,
): DataSourceOptions {
  return {
    type: 'postgres',
    url: configService.getOrThrow<string>('DATABASE_URL'),
    entities: [
      Branch,
      User,
      Doctor,
      DoctorSession,
      Appointment,
      Notification,
      AuditLog,
    ],
    migrations: [InitialSchema1735380000000],
    synchronize: false,
  };
}

void ConfigModule.forRoot({ isGlobal: true });
const cliConfigService = new ConfigService();

export const AppDataSource = new DataSource(
  buildDataSourceOptions(cliConfigService),
);
