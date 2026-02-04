import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { LearningService } from './learning.service';

@Controller('learning')
export class LearningController {
  constructor(private readonly learningService: LearningService) {}

  // Get dashboard data
  @Get('dashboard')
  async getDashboard() {
    const [statistics, insights, recentSessions, recentScores] = await Promise.all([
      this.learningService.getStatistics(),
      this.learningService.getInsights(),
      this.learningService.getSessions(10),
      this.learningService.getScores(20),
    ]);

    return {
      statistics,
      insights,
      recentSessions,
      recentScores,
    };
  }

  // Get all sessions
  @Get('sessions')
  async getSessions(@Query('limit') limit?: string) {
    return this.learningService.getSessions(limit ? parseInt(limit) : 100);
  }

  // Get all scores
  @Get('scores')
  async getScores(@Query('limit') limit?: string) {
    return this.learningService.getScores(limit ? parseInt(limit) : 100);
  }

  // Get insights
  @Get('insights')
  async getInsights() {
    return this.learningService.getInsights();
  }

  // Get statistics
  @Get('statistics')
  async getStatistics() {
    return this.learningService.getStatistics();
  }

  // Trigger correlation analysis
  @Post('analyze')
  async analyzeCorrelations() {
    const correlations = await this.learningService.analyzeCorrelations();
    return {
      success: true,
      correlations,
      message: `Analyzed ${correlations.length} feature correlations`,
    };
  }

  // Start a new session
  @Post('sessions/start')
  async startSession(
    @Body('sequenceName') sequenceName?: string,
    @Body('sequenceText') sequenceText?: string,
  ) {
    const sessionId = await this.learningService.startSession(sequenceName, sequenceText);
    return { sessionId };
  }

  // Record initial score
  @Post('sessions/initial-score')
  async recordInitialScore(
    @Body('sessionId') sessionId: string,
    @Body('score') score: number,
  ) {
    await this.learningService.recordInitialScore(sessionId, score);
    return { success: true };
  }

  // Record final score
  @Post('sessions/final-score')
  async recordFinalScore(
    @Body('sessionId') sessionId: string,
    @Body('score') score: number,
  ) {
    await this.learningService.recordFinalScore(sessionId, score);
    return { success: true };
  }

  // Record an action
  @Post('actions')
  async recordAction(
    @Body('sessionId') sessionId: string,
    @Body('actionType') actionType: string,
    @Body('url') url?: string,
    @Body('duration') duration?: number,
    @Body('metadata') metadata?: Record<string, unknown>,
  ) {
    await this.learningService.recordAction(sessionId, actionType, url, duration, metadata);
    return { success: true };
  }

  // Record a standalone score
  @Post('scores')
  async recordScore(
    @Body('score') score: number,
    @Body('url') url?: string,
    @Body('taskId') taskId?: string,
  ) {
    await this.learningService.recordScore(score, url, taskId);
    return { success: true };
  }
}

