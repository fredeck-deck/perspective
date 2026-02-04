"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Header } from "@/components/layout/Header";

type Insight = {
  id: string;
  insightType: string;
  feature: string;
  correlation: number | null;
  importance: number | null;
  description: string;
  recommendation: string | null;
  sampleSize: number;
  confidence: number | null;
  createdAt: string;
};

type ScoreRecord = {
  id: string;
  score: number;
  url: string | null;
  taskId: string | null;
  sessionId: string | null;
  createdAt: string;
};

type BrowsingSession = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  initialScore: number | null;
  finalScore: number | null;
  scoreChange: number | null;
  sequenceName: string | null;
  actions: {
    id: string;
    actionType: string;
    url: string | null;
    domain: string | null;
    duration: number | null;
    sequenceOrder: number;
  }[];
};

type Statistics = {
  totalSessions: number;
  sessionsWithScores: number;
  totalScores: number;
  totalActions: number;
  avgScoreChange: number | null;
  scoreDistribution: {
    low: number;
    medium: number;
    high: number;
  };
  topDomains: {
    domain: string;
    count: number;
  }[];
};

type DashboardData = {
  statistics: Statistics;
  insights: Insight[];
  recentSessions: BrowsingSession[];
  recentScores: ScoreRecord[];
};

export default function LearningPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/learning/dashboard");
      if (!res.ok) throw new Error("Failed to fetch learning data");
      const dashboardData = await res.json();
      setData(dashboardData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const runAnalysis = async () => {
    setAnalyzing(true);
    try {
      const res = await fetch("/api/learning/analyze", { method: "POST" });
      if (!res.ok) throw new Error("Analysis failed");
      await fetchData(); // Refresh data after analysis
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const getCorrelationColor = (correlation: number | null) => {
    if (correlation === null) return "text-gray-400";
    const abs = Math.abs(correlation);
    if (abs > 0.7) return correlation > 0 ? "text-green-600" : "text-red-600";
    if (abs > 0.4) return correlation > 0 ? "text-green-500" : "text-red-500";
    return "text-gray-500";
  };

  const getScoreColor = (score: number) => {
    if (score >= 0.7) return "bg-green-500";
    if (score >= 0.3) return "bg-yellow-500";
    return "bg-red-500";
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString();
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Header />
      <main className="flex-1 overflow-auto px-6 pt-6 pb-10">
        <div className="mx-auto max-w-7xl">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold">Learning Dashboard</h1>
              <p className="text-sm text-gray-500 mt-1">
                ML-based analysis of browsing patterns and reCAPTCHA scores
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={fetchData}
                disabled={loading}
                className="bg-gray-200 hover:bg-gray-300 rounded-md px-4 py-2 text-sm"
              >
                Refresh
              </button>
              <button
                onClick={runAnalysis}
                disabled={analyzing}
                className="bg-bytebot-bronze-dark-7 hover:bg-bytebot-bronze-dark-6 rounded-md px-4 py-2 text-sm text-white"
              >
                {analyzing ? "Analyzing..." : "Run Analysis"}
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center h-64">
              <p className="text-gray-500">Loading learning data...</p>
            </div>
          ) : error ? (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4">
              <p className="text-red-600">{error}</p>
            </div>
          ) : data ? (
            <div className="space-y-6">
              {/* Statistics Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-lg border p-4">
                  <p className="text-sm text-gray-500">Total Sessions</p>
                  <p className="text-2xl font-bold">{data.statistics.totalSessions}</p>
                </div>
                <div className="bg-white rounded-lg border p-4">
                  <p className="text-sm text-gray-500">Score Records</p>
                  <p className="text-2xl font-bold">{data.statistics.totalScores}</p>
                </div>
                <div className="bg-white rounded-lg border p-4">
                  <p className="text-sm text-gray-500">Total Actions</p>
                  <p className="text-2xl font-bold">{data.statistics.totalActions}</p>
                </div>
                <div className="bg-white rounded-lg border p-4">
                  <p className="text-sm text-gray-500">Avg Score Change</p>
                  <p className={`text-2xl font-bold ${data.statistics.avgScoreChange !== null ? (data.statistics.avgScoreChange > 0 ? "text-green-600" : "text-red-600") : ""}`}>
                    {data.statistics.avgScoreChange !== null 
                      ? `${data.statistics.avgScoreChange > 0 ? "+" : ""}${data.statistics.avgScoreChange.toFixed(3)}`
                      : "N/A"}
                  </p>
                </div>
              </div>

              {/* Score Distribution */}
              <div className="bg-white rounded-lg border p-4">
                <h2 className="text-lg font-semibold mb-4">Score Distribution</h2>
                <div className="flex gap-4 items-end h-32">
                  <div className="flex-1 flex flex-col items-center">
                    <div 
                      className="w-full bg-red-400 rounded-t"
                      style={{ height: `${Math.max(10, (data.statistics.scoreDistribution.low / Math.max(1, data.statistics.totalScores)) * 100)}%` }}
                    />
                    <p className="text-sm mt-2">Low (&lt;0.3)</p>
                    <p className="text-lg font-bold">{data.statistics.scoreDistribution.low}</p>
                  </div>
                  <div className="flex-1 flex flex-col items-center">
                    <div 
                      className="w-full bg-yellow-400 rounded-t"
                      style={{ height: `${Math.max(10, (data.statistics.scoreDistribution.medium / Math.max(1, data.statistics.totalScores)) * 100)}%` }}
                    />
                    <p className="text-sm mt-2">Medium (0.3-0.7)</p>
                    <p className="text-lg font-bold">{data.statistics.scoreDistribution.medium}</p>
                  </div>
                  <div className="flex-1 flex flex-col items-center">
                    <div 
                      className="w-full bg-green-400 rounded-t"
                      style={{ height: `${Math.max(10, (data.statistics.scoreDistribution.high / Math.max(1, data.statistics.totalScores)) * 100)}%` }}
                    />
                    <p className="text-sm mt-2">High (&gt;0.7)</p>
                    <p className="text-lg font-bold">{data.statistics.scoreDistribution.high}</p>
                  </div>
                </div>
              </div>

              {/* Insights */}
              <div className="bg-white rounded-lg border p-4">
                <h2 className="text-lg font-semibold mb-4">Feature Correlations & Insights</h2>
                {data.insights.length === 0 ? (
                  <p className="text-gray-500 text-sm">
                    No insights yet. Run analysis after collecting more session data with scores.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.insights.map((insight) => (
                      <div key={insight.id} className="border rounded-lg p-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-medium capitalize">
                            {insight.feature.replace(/([A-Z])/g, ' $1').trim()}
                          </span>
                          <span className={`font-mono text-sm ${getCorrelationColor(insight.correlation)}`}>
                            r = {insight.correlation?.toFixed(3) ?? "N/A"}
                          </span>
                        </div>
                        <p className="text-sm text-gray-600">{insight.description}</p>
                        {insight.recommendation && (
                          <p className="text-sm text-blue-600 mt-1">
                            💡 {insight.recommendation}
                          </p>
                        )}
                        <div className="flex gap-4 mt-2 text-xs text-gray-400">
                          <span>Samples: {insight.sampleSize}</span>
                          {insight.confidence !== null && (
                            <span>Confidence: {(insight.confidence * 100).toFixed(0)}%</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Top Domains */}
              {data.statistics.topDomains.length > 0 && (
                <div className="bg-white rounded-lg border p-4">
                  <h2 className="text-lg font-semibold mb-4">Top Visited Domains</h2>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                    {data.statistics.topDomains.map((d, i) => (
                      <div key={i} className="bg-gray-50 rounded p-2 text-sm">
                        <p className="font-medium truncate">{d.domain}</p>
                        <p className="text-gray-500">{d.count} visits</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Scores */}
              <div className="bg-white rounded-lg border p-4">
                <h2 className="text-lg font-semibold mb-4">Recent Scores</h2>
                {data.recentScores.length === 0 ? (
                  <p className="text-gray-500 text-sm">No scores recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="text-left py-2">Score</th>
                          <th className="text-left py-2">URL</th>
                          <th className="text-left py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentScores.map((score) => (
                          <tr key={score.id} className="border-b">
                            <td className="py-2">
                              <span className={`inline-block w-3 h-3 rounded-full mr-2 ${getScoreColor(score.score)}`} />
                              {score.score.toFixed(2)}
                            </td>
                            <td className="py-2 text-gray-600 truncate max-w-xs">
                              {score.url || "N/A"}
                            </td>
                            <td className="py-2 text-gray-500">
                              {formatDate(score.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent Sessions */}
              <div className="bg-white rounded-lg border p-4">
                <h2 className="text-lg font-semibold mb-4">Recent Browsing Sessions</h2>
                {data.recentSessions.length === 0 ? (
                  <p className="text-gray-500 text-sm">No sessions recorded yet.</p>
                ) : (
                  <div className="space-y-3">
                    {data.recentSessions.map((session) => (
                      <div key={session.id} className="border rounded-lg p-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-medium">
                            {session.sequenceName || "Unnamed Session"}
                          </span>
                          <span className="text-sm text-gray-500">
                            {formatDate(session.startedAt)}
                          </span>
                        </div>
                        <div className="flex gap-4 text-sm">
                          <span>
                            Initial: {session.initialScore?.toFixed(2) ?? "N/A"}
                          </span>
                          <span>
                            Final: {session.finalScore?.toFixed(2) ?? "N/A"}
                          </span>
                          <span className={session.scoreChange !== null ? (session.scoreChange > 0 ? "text-green-600" : "text-red-600") : ""}>
                            Change: {session.scoreChange !== null 
                              ? `${session.scoreChange > 0 ? "+" : ""}${session.scoreChange.toFixed(3)}`
                              : "N/A"}
                          </span>
                          <span className="text-gray-500">
                            {session.actions.length} actions
                          </span>
                        </div>
                        {session.actions.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {session.actions.slice(0, 10).map((action, i) => (
                              <span 
                                key={i}
                                className="bg-gray-100 text-xs px-2 py-1 rounded"
                                title={action.url || action.actionType}
                              >
                                {action.actionType}
                                {action.domain && `: ${action.domain}`}
                              </span>
                            ))}
                            {session.actions.length > 10 && (
                              <span className="text-xs text-gray-400">
                                +{session.actions.length - 10} more
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

