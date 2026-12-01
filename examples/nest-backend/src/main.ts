import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createSpentTokenStore } from './adapters/spent-store.ts';
import { AppModule } from './app.module.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const store = await createSpentTokenStore(config.DATABASE_URL);
const app = await NestFactory.create(AppModule.register({ config, store }));
app.enableShutdownHooks();
await app.listen(config.PORT, '0.0.0.0');
console.log(JSON.stringify({ level: 'info', msg: 'nest backend listening', port: config.PORT }));
