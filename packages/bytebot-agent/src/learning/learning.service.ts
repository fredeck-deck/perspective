import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type FeatureVector = {
  sessionDuration: number;
  actionCount: number;
  uniqueDomains: number;
  domainDiversity: number;
  avgActionDuration: number;
  navigateCount: number;
  clickCount: number;
  scrollCount: number;
  typeCount: number;
  waitCount: number;
};

type SessionWithActions = {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  initialScore: number | null;
  finalScore: number | null;
  scoreChange: number | null;
  sequenceName: string | null;
  sequenceText: string | null;
  actions: {
    id: string;
    actionType: string;
    url: string | null;
    domain: string | null;
    duration: number | null;
    sequenceOrder: number;
  }[];
};

type CorrelationResult = {
  feature: string;
  correlation: number;
  sampleSize: number;
};

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Start a new browsing session
  async startSession(sequenceName?: string, sequenceText?: string): Promise<string> {
    const session = await this.prisma.browsingSession.create({
      data: {
        sequenceName,
        sequenceText,
      },
    });
    this.logger.log(`Started browsing session: ${session.id}`);
    return session.id;
  }

  // Record initial score for a session
  async recordInitialScore(sessionId: string, score: number): Promise<void> {
    await this.prisma.browsingSession.update({
      where: { id: sessionId },
      data: { initialScore: score },
    });
    
    await this.prisma.scoreRecord.create({
      data: {
        score,
        sessionId,
      },
    });
    
    this.logger.log(`Recorded initial score ${score} for session ${sessionId}`);
  }

  // Record final score and compute change
  async recordFinalScore(sessionId: string, score: number): Promise<void> {
    const session = await this.prisma.browsingSession.findUnique({
      where: { id: sessionId },
    });

    const scoreChange = session?.initialScore != null 
      ? score - session.initialScore 
      : null;

    await this.prisma.browsingSession.update({
      where: { id: sessionId },
      data: {
        finalScore: score,
        scoreChange,
        endedAt: new Date(),
      },
    });

    await this.prisma.scoreRecord.create({
      data: {
        score,
        sessionId,
      },
    });

    this.logger.log(`Recorded final score ${score} (change: ${scoreChange}) for session ${sessionId}`);
  }

  // Record a browsing action
  async recordAction(
    sessionId: string,
    actionType: string,
    url?: string,
    duration?: number,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    // Get current action count for ordering
    const actionCount = await this.prisma.browsingAction.count({
      where: { sessionId },
    });

    // Extract domain from URL
    let domain: string | undefined;
    if (url) {
      try {
        domain = new URL(url).hostname;
      } catch {
        domain = url;
      }
    }

    await this.prisma.browsingAction.create({
      data: {
        sessionId,
        actionType,
        url,
        domain,
        duration,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : undefined,
        sequenceOrder: actionCount,
      },
    });
  }

  // Record a standalone score (not tied to a session)
  async recordScore(score: number, url?: string, taskId?: string): Promise<void> {
    await this.prisma.scoreRecord.create({
      data: {
        score,
        url,
        taskId,
      },
    });
    this.logger.log(`Recorded score: ${score} for URL: ${url || 'N/A'}`);
  }

  // Get all sessions with their actions
  async getSessions(limit = 100): Promise<SessionWithActions[]> {
    return this.prisma.browsingSession.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        actions: {
          orderBy: { sequenceOrder: 'asc' },
        },
      },
    });
  }

  // Get all score records
  async getScores(limit = 100) {
    return this.prisma.scoreRecord.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
    });
  }

  // Get learning insights
  async getInsights() {
    return this.prisma.learningInsight.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  // Compute feature vector for a session
  private computeFeatures(session: SessionWithActions): FeatureVector {
    const actions = session.actions;
    const domains = new Set(actions.map(a => a.domain).filter(Boolean));
    
    const sessionDuration = session.endedAt 
      ? session.endedAt.getTime() - session.startedAt.getTime()
      : 0;

    const actionCounts = {
      navigate: 0,
      click: 0,
      scroll: 0,
      type: 0,
      wait: 0,
    };

    let totalDuration = 0;
    for (const action of actions) {
      const type = action.actionType.toLowerCase();
      if (type in actionCounts) {
        actionCounts[type as keyof typeof actionCounts]++;
      }
      if (action.duration) {
        totalDuration += action.duration;
      }
    }

    return {
      sessionDuration,
      actionCount: actions.length,
      uniqueDomains: domains.size,
      domainDiversity: actions.length > 0 ? domains.size / actions.length : 0,
      avgActionDuration: actions.length > 0 ? totalDuration / actions.length : 0,
      navigateCount: actionCounts.navigate,
      clickCount: actionCounts.click,
      scrollCount: actionCounts.scroll,
      typeCount: actionCounts.type,
      waitCount: actionCounts.wait,
    };
  }

  // Calculate Pearson correlation coefficient
  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    if (n === 0 || n !== y.length) return 0;

    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((total, xi, i) => total + xi * y[i], 0);
    const sumX2 = x.reduce((total, xi) => total + xi * xi, 0);
    const sumY2 = y.reduce((total, yi) => total + yi * yi, 0);

    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt(
      (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
    );

    if (denominator === 0) return 0;
    return numerator / denominator;
  }

  // Analyze correlations between features and score changes
  async analyzeCorrelations(): Promise<CorrelationResult[]> {
    const sessions = await this.prisma.browsingSession.findMany({
      where: {
        scoreChange: { not: null },
      },
      include: {
        actions: {
          orderBy: { sequenceOrder: 'asc' },
        },
      },
    });

    if (sessions.length < 3) {
      this.logger.warn('Not enough sessions with score data for correlation analysis');
      return [];
    }

    // Compute features for all sessions
    const featureVectors = sessions.map(s => this.computeFeatures(s));
    const scoreChanges = sessions.map(s => s.scoreChange!);

    // Calculate correlations for each feature
    const featureNames: (keyof FeatureVector)[] = [
      'sessionDuration',
      'actionCount',
      'uniqueDomains',
      'domainDiversity',
      'avgActionDuration',
      'navigateCount',
      'clickCount',
      'scrollCount',
      'typeCount',
      'waitCount',
    ];

    const correlations: CorrelationResult[] = [];

    for (const feature of featureNames) {
      const featureValues = featureVectors.map(fv => fv[feature]);
      const correlation = this.pearsonCorrelation(featureValues, scoreChanges);
      
      correlations.push({
        feature,
        correlation,
        sampleSize: sessions.length,
      });
    }

    // Sort by absolute correlation (strongest correlations first)
    correlations.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

    // Store insights
    for (const corr of correlations) {
      const description = this.generateInsightDescription(corr.feature, corr.correlation);
      const recommendation = this.generateRecommendation(corr.feature, corr.correlation);

      await this.prisma.learningInsight.upsert({
        where: {
          id: `correlation_${corr.feature}`,
        },
        create: {
          id: `correlation_${corr.feature}`,
          insightType: 'correlation',
          feature: corr.feature,
          correlation: corr.correlation,
          description,
          recommendation,
          sampleSize: corr.sampleSize,
          confidence: Math.min(corr.sampleSize / 30, 1), // Higher confidence with more samples
        },
        update: {
          correlation: corr.correlation,
          description,
          recommendation,
          sampleSize: corr.sampleSize,
          confidence: Math.min(corr.sampleSize / 30, 1),
        },
      });
    }

    this.logger.log(`Analyzed correlations from ${sessions.length} sessions`);
    return correlations;
  }

  private generateInsightDescription(feature: string, correlation: number): string {
    const strength = Math.abs(correlation) > 0.7 ? 'strong' 
      : Math.abs(correlation) > 0.4 ? 'moderate' 
      : 'weak';
    const direction = correlation > 0 ? 'positive' : 'negative';
    
    const featureDescriptions: Record<string, string> = {
      sessionDuration: 'session duration',
      actionCount: 'number of actions',
      uniqueDomains: 'number of unique domains visited',
      domainDiversity: 'domain diversity ratio',
      avgActionDuration: 'average action duration',
      navigateCount: 'number of page navigations',
      clickCount: 'number of clicks',
      scrollCount: 'number of scroll actions',
      typeCount: 'number of typing actions',
      waitCount: 'number of wait actions',
    };

    const desc = featureDescriptions[feature] || feature;
    return `${strength.charAt(0).toUpperCase() + strength.slice(1)} ${direction} correlation (${correlation.toFixed(3)}) between ${desc} and score improvement.`;
  }

  private generateRecommendation(feature: string, correlation: number): string {
    if (Math.abs(correlation) < 0.3) {
      return 'No significant impact on score. Consider other factors.';
    }

    const recommendations: Record<string, { positive: string; negative: string }> = {
      sessionDuration: {
        positive: 'Longer browsing sessions tend to improve scores. Consider extending session duration.',
        negative: 'Shorter, focused sessions may be more effective.',
      },
      uniqueDomains: {
        positive: 'Visiting more unique domains improves scores. Diversify browsing patterns.',
        negative: 'Focus on fewer domains for better results.',
      },
      domainDiversity: {
        positive: 'Higher domain diversity correlates with better scores.',
        negative: 'More focused browsing on specific domains may help.',
      },
      scrollCount: {
        positive: 'More scrolling activity improves scores. Add more scroll actions to sequences.',
        negative: 'Reduce excessive scrolling in sequences.',
      },
      clickCount: {
        positive: 'More click interactions improve scores. Add more click actions.',
        negative: 'Reduce click frequency in sequences.',
      },
      navigateCount: {
        positive: 'More page navigations improve scores. Visit more pages.',
        negative: 'Reduce page navigations for better results.',
      },
    };

    const rec = recommendations[feature];
    if (rec) {
      return correlation > 0 ? rec.positive : rec.negative;
    }
    
    return correlation > 0 
      ? `Increasing ${feature} may improve scores.`
      : `Decreasing ${feature} may improve scores.`;
  }

  // Get summary statistics
  async getStatistics() {
    const [
      totalSessions,
      sessionsWithScores,
      totalScores,
      totalActions,
      avgScoreChange,
    ] = await Promise.all([
      this.prisma.browsingSession.count(),
      this.prisma.browsingSession.count({
        where: { scoreChange: { not: null } },
      }),
      this.prisma.scoreRecord.count(),
      this.prisma.browsingAction.count(),
      this.prisma.browsingSession.aggregate({
        _avg: { scoreChange: true },
        where: { scoreChange: { not: null } },
      }),
    ]);

    // Get score distribution
    const scores = await this.prisma.scoreRecord.findMany({
      select: { score: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const scoreDistribution = {
      low: scores.filter(s => s.score < 0.3).length,
      medium: scores.filter(s => s.score >= 0.3 && s.score < 0.7).length,
      high: scores.filter(s => s.score >= 0.7).length,
    };

    // Get top domains
    const domainCounts = await this.prisma.browsingAction.groupBy({
      by: ['domain'],
      _count: { domain: true },
      where: { domain: { not: null } },
      orderBy: { _count: { domain: 'desc' } },
      take: 10,
    });

    return {
      totalSessions,
      sessionsWithScores,
      totalScores,
      totalActions,
      avgScoreChange: avgScoreChange._avg.scoreChange,
      scoreDistribution,
      topDomains: domainCounts.map(d => ({
        domain: d.domain,
        count: d._count.domain,
      })),
    };
  }
}

