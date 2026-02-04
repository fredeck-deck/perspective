import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface RecaptchaScore {
  score: number;
  timestamp: string;
  url?: string;
}

// Singleton instance for global access (used by computer-use handler)
let globalRecaptchaService: RecaptchaService | null = null;

@Injectable()
export class RecaptchaService {
  private readonly logger = new Logger(RecaptchaService.name);
  private currentScore: RecaptchaScore | null = null;
  private prisma: PrismaService | null = null;

  constructor() {
    // Register as global singleton
    globalRecaptchaService = this;
  }

  /**
   * Set the Prisma service for database operations
   */
  setPrismaService(prisma: PrismaService): void {
    this.prisma = prisma;
  }

  /**
   * Get the global instance (for use outside DI context)
   */
  static getInstance(): RecaptchaService | null {
    return globalRecaptchaService;
  }

  /**
   * Store a new reCAPTCHA score
   */
  async setScore(score: number, url?: string, taskId?: string): Promise<RecaptchaScore> {
    this.currentScore = {
      score,
      timestamp: new Date().toISOString(),
      url,
    };
    this.logger.log(`reCAPTCHA score updated: ${score}`);

    // Also record in learning database if Prisma is available
    if (this.prisma) {
      try {
        await this.prisma.scoreRecord.create({
          data: {
            score,
            url,
            taskId,
          },
        });
        this.logger.log(`Score recorded in learning database`);
      } catch (error) {
        this.logger.warn(`Failed to record score in learning database: ${error}`);
      }
    }

    return this.currentScore;
  }

  /**
   * Get the current/latest reCAPTCHA score
   */
  getScore(): RecaptchaScore | null {
    return this.currentScore;
  }

  /**
   * Parse score from text content (e.g., extracted from page)
   * Looks for patterns like "Your score is: 0.7" or "score: 0.9"
   */
  parseScoreFromText(text: string): number | null {
    // Pattern: "Your score is: X.X" or "score is: X.X" or "Score: X.X"
    const patterns = [
      /your\s+score\s+is[:\s]+(\d+\.?\d*)/i,
      /score\s+is[:\s]+(\d+\.?\d*)/i,
      /score[:\s]+(\d+\.?\d*)/i,
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) {
        const score = parseFloat(match[1]);
        if (!isNaN(score) && score >= 0 && score <= 1) {
          return score;
        }
      }
    }

    return null;
  }

  /**
   * Try to extract score from OCR/text recognition of a screenshot
   * Returns true if a score was found and stored
   */
  async tryExtractAndStoreScore(ocrText: string, taskId?: string): Promise<boolean> {
    const score = this.parseScoreFromText(ocrText);
    if (score !== null) {
      await this.setScore(score, 'antcpt.com/score_detector', taskId);
      return true;
    }
    return false;
  }
}

