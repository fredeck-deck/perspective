import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PeerHelpService } from './peer-help.service';
import { AnthropicModule } from '../anthropic/anthropic.module';
import { OpenAIModule } from '../openai/openai.module';
import { GoogleModule } from '../google/google.module';
import { MessagesModule } from '../messages/messages.module';

@Module({
  imports: [ConfigModule, AnthropicModule, OpenAIModule, GoogleModule, MessagesModule],
  providers: [PeerHelpService],
  exports: [PeerHelpService],
})
export class PeerHelpModule {}
