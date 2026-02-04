import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { SupervisorService } from './supervisor.service';
import { SupervisorGateway } from './supervisor.gateway';
import { SupervisorController } from './supervisor.controller';
import { AnthropicModule } from '../anthropic/anthropic.module';
import { OpenAIModule } from '../openai/openai.module';
import { GoogleModule } from '../google/google.module';

@Module({
  imports: [ConfigModule, ScheduleModule.forRoot(), AnthropicModule, OpenAIModule, GoogleModule],
  controllers: [SupervisorController],
  providers: [SupervisorService, SupervisorGateway],
  exports: [SupervisorService],
})
export class SupervisorModule {}
