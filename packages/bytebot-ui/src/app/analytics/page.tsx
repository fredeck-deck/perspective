"use client";

import React, { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
  ArrowUp01Icon,
  ArrowDown01Icon,
} from "hugeicons-react";

interface MetricCard {
  label: string;
  value: string;
  change: number;
  changeLabel: string;
}

interface WorkflowMetric {
  id: string;
  name: string;
  tasksCompleted: number;
  successRate: number;
  avgDuration: string;
  trend: "up" | "down" | "stable";
}

const metrics: MetricCard[] = [
  { label: "Total Tasks Completed", value: "12,847", change: 12.5, changeLabel: "vs last week" },
  { label: "Success Rate", value: "94.2%", change: 2.1, changeLabel: "vs last week" },
  { label: "Avg. Task Duration", value: "2m 34s", change: -8.3, changeLabel: "faster" },
  { label: "Active Workflows", value: "7", change: 0, changeLabel: "no change" },
];

const workflowMetrics: WorkflowMetric[] = [
  { id: "1", name: "Customer Emails", tasksCompleted: 4521, successRate: 96.8, avgDuration: "1m 23s", trend: "up" },
  { id: "2", name: "Customer Livechat", tasksCompleted: 3892, successRate: 94.2, avgDuration: "2m 45s", trend: "up" },
  { id: "3", name: "Customer Facebook", tasksCompleted: 1847, successRate: 91.5, avgDuration: "3m 12s", trend: "stable" },
  { id: "4", name: "Refund Ops", tasksCompleted: 1523, successRate: 98.1, avgDuration: "4m 08s", trend: "up" },
  { id: "5", name: "Chargeback Ops", tasksCompleted: 1064, successRate: 87.3, avgDuration: "5m 42s", trend: "down" },
];

export default function AnalyticsPage() {
  const [timeRange, setTimeRange] = useState<"day" | "week" | "month">("week");

  return (
    <DashboardLayout
      title="Performance Analytics"
      subtitle="Monitor your autonomous workflow performance"
      headerRight={
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-bytebot-bronze-dark-2 p-1">
          {(["day", "week", "month"] as const).map((range) => (
            <button
              key={range}
              onClick={() => setTimeRange(range)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                timeRange === range
                  ? "text-white"
                  : "text-bytebot-bronze-dark-11 hover:text-white"
              }`}
            >
              {range.charAt(0).toUpperCase() + range.slice(1)}
            </button>
          ))}
        </div>
      }
    >
      {/* Metric Cards */}
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric, index) => (
          <div
            key={index}
            className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-5"
          >
            <p className="text-sm text-bytebot-bronze-dark-11">{metric.label}</p>
            <p className="mt-2 text-3xl font-semibold text-white">{metric.value}</p>
            <div className="mt-2 flex items-center gap-1">
              {metric.change > 0 ? (
                <ArrowUp01Icon className="h-4 w-4 text-green-400" />
              ) : metric.change < 0 ? (
                <ArrowDown01Icon className="h-4 w-4 text-red-400" />
              ) : null}
              <span
                className={`text-sm ${
                  metric.change > 0
                    ? "text-green-400"
                    : metric.change < 0
                    ? "text-red-400"
                    : "text-bytebot-bronze-dark-11"
                }`}
              >
                {metric.change > 0 ? "+" : ""}
                {metric.change !== 0 ? `${metric.change}%` : ""} {metric.changeLabel}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Chart Placeholder */}
      <div className="mb-8 rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
        <h3 className="mb-4 text-lg font-medium text-white">Tasks Over Time</h3>
        <div className="flex h-64 items-center justify-center rounded-lg bg-bytebot-bronze-dark-1">
          <div className="text-center">
            <div className="mx-auto mb-3 flex items-end justify-center gap-1">
              {[40, 65, 45, 80, 55, 70, 90, 60, 75, 85, 95, 70].map((h, i) => (
                <div
                  key={i}
                  className="w-6 rounded-t gradient-highlight opacity-70"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
            <p className="text-sm text-bytebot-bronze-dark-11">
              Task completion trend (last 12 periods)
            </p>
          </div>
        </div>
      </div>

      {/* Workflow Performance Table */}
      <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2">
        <div className="border-b border-white/10 px-6 py-4">
          <h3 className="text-lg font-medium text-white">Workflow Performance</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/10">
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Workflow
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Tasks Completed
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Success Rate
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Avg. Duration
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Trend
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {workflowMetrics.map((workflow) => (
                <tr key={workflow.id} className="hover:bg-white/5">
                  <td className="px-6 py-4">
                    <span className="font-medium text-white">{workflow.name}</span>
                  </td>
                  <td className="px-6 py-4 text-bytebot-bronze-dark-11">
                    {workflow.tasksCompleted.toLocaleString()}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-white/10">
                        <div
                          className={`h-full rounded-full ${
                            workflow.successRate >= 95
                              ? "bg-green-500"
                              : workflow.successRate >= 90
                              ? "bg-yellow-500"
                              : "bg-red-500"
                          }`}
                          style={{ width: `${workflow.successRate}%` }}
                        />
                      </div>
                      <span
                        className={
                          workflow.successRate >= 95
                            ? "text-green-400"
                            : workflow.successRate >= 90
                            ? "text-yellow-400"
                            : "text-red-400"
                        }
                      >
                        {workflow.successRate}%
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-bytebot-bronze-dark-11">
                    {workflow.avgDuration}
                  </td>
                  <td className="px-6 py-4">
                    {workflow.trend === "up" ? (
                      <ArrowUp01Icon className="h-5 w-5 text-green-400" />
                    ) : workflow.trend === "down" ? (
                      <ArrowDown01Icon className="h-5 w-5 text-red-400" />
                    ) : (
                      <span className="text-bytebot-bronze-dark-11">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}
