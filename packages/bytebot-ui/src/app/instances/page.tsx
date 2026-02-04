"use client";

import React from "react";
import { Header } from "@/components/layout/Header";
import { Loader } from "@/components/ui/loader";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlayIcon, Tick02Icon } from "@hugeicons/core-free-icons";

type TaskInfo = {
  id: string;
  description: string;
  status: string;
};

type ScoreInfo = {
  score: number | null;
  timestamp?: string;
};

type Instance = {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
  notes?: string;
  latestTask?: TaskInfo | null;
  recaptchaScore?: ScoreInfo | null;
};

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) {
    return (
      <div className="px-2 py-1 rounded bg-gray-200 text-gray-500 text-xs font-mono">
        --
      </div>
    );
  }
  
  // Color based on score: green >= 0.7, yellow >= 0.3, red < 0.3
  let bgColor = "bg-red-500";
  let textColor = "text-white";
  if (score >= 0.7) {
    bgColor = "bg-green-500";
  } else if (score >= 0.3) {
    bgColor = "bg-yellow-500";
    textColor = "text-black";
  }
  
  return (
    <div className={`px-2 py-1 rounded ${bgColor} ${textColor} text-xs font-mono font-bold`}>
      {score.toFixed(1)}
    </div>
  );
}

const STATUS_COLORS: Record<string, string> = {
  COMPLETED: "bg-green-500",
  RUNNING: "bg-blue-500",
  PENDING: "bg-yellow-500",
  FAILED: "bg-red-500",
  CANCELLED: "bg-gray-400",
  NEEDS_HELP: "bg-orange-500",
  NEEDS_REVIEW: "bg-orange-500",
};

function TaskStatusBadge({ status }: { status: string }) {
  const isActive = status === "RUNNING" || status === "PENDING";
  const color = STATUS_COLORS[status] || "bg-gray-400";
  
  return (
    <div className="flex items-center gap-1.5">
      {isActive ? (
        <Loader size={12} />
      ) : (
        <span className={`inline-block w-2 h-2 rounded-full ${color}`} />
      )}
      <span className="text-xs text-bytebot-bronze-light-11 capitalize">
        {status.toLowerCase().replace("_", " ")}
      </span>
    </div>
  );
}


// Build a view-only preview URL by iframing a headerless embedded desktop page
function buildPreviewUrl(uiUrl: string): string {
  const clean = uiUrl.endsWith("/") ? uiUrl.slice(0, -1) : uiUrl;
  return `${clean}/embed/desktop`;
}

function buildTasksUrl(uiUrl: string): string {
  const clean = uiUrl.endsWith("/") ? uiUrl.slice(0, -1) : uiUrl;
  return `${clean}/tasks`;
}

function hasMessage(e: unknown): e is { message: string } {
  if (typeof e !== "object" || e === null) return false;
  const maybe = e as { message?: unknown };
  return typeof maybe.message === "string";
}

export default function InstancesPage() {
  const [instances, setInstances] = React.useState<Instance[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [prompt, setPrompt] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const fetchInstances = React.useCallback(async () => {
    try {
      // Fetch tasks, health, and scores in parallel
      const [tasksRes, healthRes, scoresRes] = await Promise.all([
        fetch("/api/instances/tasks", { cache: "no-store" }),
        fetch("/api/instances/health", { cache: "no-store" }),
        fetch("/api/instances/scores", { cache: "no-store" }),
      ]);

      if (!tasksRes.ok) return;
      const allInstances: Instance[] = await tasksRes.json();
      
      // Get healthy instance URLs
      const healthyUrls = new Set<string>();
      if (healthRes.ok) {
        const healthy: Instance[] = await healthRes.json();
        healthy.forEach((h) => healthyUrls.add(h.uiUrl));
      }
      
      // Get scores map
      const scoresMap = new Map<string, ScoreInfo>();
      if (scoresRes.ok) {
        const scoresData: Instance[] = await scoresRes.json();
        scoresData.forEach((s) => {
          if (s.recaptchaScore) {
            scoresMap.set(s.uiUrl, s.recaptchaScore);
          }
        });
      }
      
      // Merge and filter
      const runningInstances = allInstances
        .filter((inst) => healthyUrls.has(inst.uiUrl))
        .map((inst) => ({
          ...inst,
          recaptchaScore: scoresMap.get(inst.uiUrl) || null,
        }));
      
      setInstances(runningInstances);
    } catch {
      // keep existing
    }
  }, []);

  React.useEffect(() => {
    setLoading(true);
    fetchInstances().finally(() => setLoading(false));
    // Poll every 5 seconds to update task status
    const interval = setInterval(fetchInstances, 5000);
    return () => clearInterval(interval);
  }, [fetchInstances]);

  const broadcast = async () => {
    if (!prompt.trim()) return;
    setSending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/broadcast-task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: prompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(`Error: ${data?.error || "Unknown error"}`);
      } else {
        setMessage(`Sent to ${data.sent} instance(s). Failures: ${data.failed?.length || 0}`);
      }
    } catch (e: unknown) {
      const msg = hasMessage(e) ? e.message : "Failed to send";
      setMessage(msg);
    } finally {
      setSending(false);
    }
  };

  const runScoreCheck = async (uiUrl: string) => {
    try {
      const res = await fetch("/api/instances/score-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uiUrl }),
      });
      if (!res.ok) {
        console.error("Failed to run score check");
      }
      // Refresh instances after a short delay
      setTimeout(fetchInstances, 1000);
    } catch (e) {
      console.error("Error running score check:", e);
    }
  };

  const runBrowsingSequence = async (uiUrl: string) => {
    try {
      const res = await fetch("/api/instances/browsing-sequence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uiUrl }),
      });
      if (!res.ok) {
        console.error("Failed to run browsing sequence");
      }
      // Refresh instances after a short delay
      setTimeout(fetchInstances, 1000);
    } catch (e) {
      console.error("Error running browsing sequence:", e);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <Header />
      <main className="flex-1 overflow-auto px-6 pt-6 pb-10">
        <div className="mx-auto max-w-6xl">
          <h1 className="mb-6 text-xl font-medium">Machines Dashboard</h1>
          {/* Broadcast prompt box */}
          <div className="bg-bytebot-bronze-light-2 border-bytebot-bronze-light-7 mb-6 rounded-xl border p-4">
            <div className="mb-2 text-sm font-medium">Broadcast a task to all machines</div>
            <div className="flex items-end gap-2">
              <textarea
                className="flex-1 rounded-md border p-2 text-sm"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe the task..."
              />
              <button
                onClick={broadcast}
                disabled={sending || !prompt.trim()}
                className="bg-bytebot-bronze-dark-7 hover:bg-bytebot-bronze-dark-6 rounded-md px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {sending ? "Sending..." : "Run on all"}
              </button>
            </div>
            {message && <div className="mt-2 text-xs text-bytebot-bronze-light-11">{message}</div>}
          </div>
          {loading ? (
            <div className="text-center py-8 text-bytebot-bronze-light-11">
              Checking running instances...
            </div>
          ) : instances.length === 0 ? (
            <div className="text-center py-8 text-bytebot-bronze-light-11">
              No running instances found.
            </div>
          ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {instances.map((inst) => (
              <div
                key={inst.name + inst.uiUrl}
                className="bg-bytebot-bronze-light-2 border-bytebot-bronze-light-7 rounded-xl border p-5"
              >
                <div className="mb-2 flex items-center justify-between">
                  <div className="text-base font-medium">{inst.name}</div>
                  {/* reCAPTCHA Score Badge */}
                  <ScoreBadge score={inst.recaptchaScore?.score ?? null} />
                </div>
                <div className="space-y-2 text-sm">
                  {inst.notes && (
                    <div className="text-bytebot-bronze-light-11">
                      {inst.notes}
                    </div>
                  )}
                  {/* Read-only live preview */}
                  <a
                    href={buildTasksUrl(inst.uiUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block mt-3 overflow-hidden rounded-lg border border-bytebot-bronze-light-6 hover:ring-2 hover:ring-bytebot-bronze-dark-6 transition"
                    title={`Open ${inst.name} tasks`}
                  >
                    <iframe
                      src={buildPreviewUrl(inst.uiUrl)}
                      className="h-48 w-full pointer-events-none"
                      title={`${inst.name}-preview`}
                      sandbox="allow-same-origin allow-scripts"
                    />
                  </a>
                  {/* Current/Last Task */}
                  <div className="mt-2 p-2 bg-bytebot-bronze-light-3 rounded-md min-h-[44px]">
                    {inst.latestTask ? (
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-bytebot-bronze-dark-9 line-clamp-2 flex-1">
                          {inst.latestTask.description}
                        </p>
                        <TaskStatusBadge status={inst.latestTask.status} />
                      </div>
                    ) : (
                      <p className="text-xs text-bytebot-bronze-light-10 italic">No tasks yet</p>
                    )}
                  </div>
                  {/* Action Buttons */}
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        runBrowsingSequence(inst.uiUrl);
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-bytebot-bronze-dark-7 hover:bg-bytebot-bronze-dark-6 text-white transition"
                    >
                      <HugeiconsIcon icon={PlayIcon} className="w-4 h-4" />
                      Run Sequence
                    </button>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        runScoreCheck(inst.uiUrl);
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-green-600 hover:bg-green-500 text-white transition"
                    >
                      <HugeiconsIcon icon={Tick02Icon} className="w-4 h-4" />
                      Score Check
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          )}
        </div>
      </main>
    </div>
  );
}


