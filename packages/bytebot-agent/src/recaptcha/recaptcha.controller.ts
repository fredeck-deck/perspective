import { Controller, Get, Post, Body } from '@nestjs/common';
import { RecaptchaService, RecaptchaScore } from './recaptcha.service';

interface SetScoreDto {
  score: number;
  url?: string;
  taskId?: string;
}

@Controller('recaptcha')
export class RecaptchaController {
  constructor(private readonly recaptchaService: RecaptchaService) {}

  @Get('score')
  getScore(): RecaptchaScore | { score: null } {
    const score = this.recaptchaService.getScore();
    return score || { score: null };
  }

  @Post('score')
  async setScore(@Body() dto: SetScoreDto): Promise<RecaptchaScore> {
    return this.recaptchaService.setScore(dto.score, dto.url, dto.taskId);
  }

  @Post('parse')
  async parseScore(@Body() dto: { text: string; taskId?: string }): Promise<{ score: number | null }> {
    const score = this.recaptchaService.parseScoreFromText(dto.text);
    if (score !== null) {
      // Also store it
      await this.recaptchaService.setScore(score, 'antcpt.com/score_detector', dto.taskId);
    }
    return { score };
  }
}

