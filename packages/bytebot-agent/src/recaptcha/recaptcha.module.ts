import { Module, OnModuleInit } from '@nestjs/common';
import { RecaptchaService } from './recaptcha.service';
import { RecaptchaController } from './recaptcha.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  imports: [PrismaModule],
  providers: [RecaptchaService],
  controllers: [RecaptchaController],
  exports: [RecaptchaService],
})
export class RecaptchaModule implements OnModuleInit {
  constructor(
    private readonly recaptchaService: RecaptchaService,
    private readonly prismaService: PrismaService,
  ) {}

  onModuleInit() {
    // Inject Prisma into RecaptchaService for learning data storage
    this.recaptchaService.setPrismaService(this.prismaService);
  }
}

