"use client";

import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { PlayIcon, PauseIcon, Settings02Icon, PencilEdit01Icon, Copy01Icon, Delete02Icon, Loading03Icon } from "hugeicons-react";

export interface Workflow {
  id: string; // Unique ID (K8s instanceId or port number)
  name: string;
  status: "running" | "paused" | "stopped" | "error" | "idle" | "pending";
  instanceId: string; // Unique instance ID (same as id)
  tasksCompleted: number;
  tasksTotal: number;
  lastActivity?: string;
  screenshotUrl?: string;
  uiUrl?: string;
  desktopService?: string; // K8s service name for desktop
  latestTask?: {
    id: string;
    description: string;
    status: string;
  } | null;
}

interface WorkflowCardProps {
  workflow: Workflow;
  onToggle?: (id: string) => void;
  onSettings?: (id: string) => void;
  onRename?: (id: string, newName: string) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
}

const statusColors: Record<string, string> = {
  running: "bg-green-500",
  paused: "bg-yellow-500",
  stopped: "bg-gray-500",
  error: "bg-red-500",
  idle: "bg-blue-500",
  pending: "bg-orange-500",
};

const statusLabels: Record<string, string> = {
  running: "Running",
  paused: "Paused",
  stopped: "Stopped",
  error: "Error",
  idle: "Idle",
  pending: "Pending",
};

export function WorkflowCard({ workflow, onToggle, onSettings, onRename, onDuplicate, onDelete }: WorkflowCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(workflow.name);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeError, setIframeError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Use IntersectionObserver to lazy load VNC iframe only when visible
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
        }
      },
      { threshold: 0.1, rootMargin: "100px" }
    );

    if (cardRef.current) {
      observer.observe(cardRef.current);
    }

    return () => observer.disconnect();
  }, []);

  // Stable iframe URL with cache buster only on mount or retry
  const iframeSrc = useMemo(() => {
    if (!workflow.desktopService) return null;
    // Only regenerate URL on mount or when retryCount changes (manual retry)
    return `/embed/desktop?target=${encodeURIComponent(workflow.desktopService)}&_t=${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow.desktopService, retryCount]);

  const dockerIframeSrc = useMemo(() => {
    if (!workflow.uiUrl) return null;
    return `${workflow.uiUrl.replace(/\/$/, "")}/embed/desktop?_t=${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow.uiUrl, retryCount]);

  // Manual retry function - only called when user clicks to retry after error
  const handleRetry = useCallback(() => {
    setRetryCount(c => c + 1);
    setIframeLoaded(false);
    setIframeError(false);
  }, []);

  const handleIframeLoad = useCallback(() => {
    setIframeLoaded(true);
    setIframeError(false);
  }, []);

  const handleIframeError = useCallback(() => {
    setIframeError(true);
    setIframeLoaded(true);
  }, []);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleSave = () => {
    const trimmedName = editName.trim();
    if (trimmedName && trimmedName !== workflow.name) {
      onRename?.(workflow.id, trimmedName);
    } else {
      setEditName(workflow.name);
    }
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSave();
    } else if (e.key === "Escape") {
      setEditName(workflow.name);
      setIsEditing(false);
    }
  };

  const handleDelete = () => {
    onDelete?.(workflow.id);
    setShowDeleteConfirm(false);
  };

  return (
    <div ref={cardRef} className="group relative overflow-hidden rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 transition-all hover:border-white/20 hover:bg-bytebot-bronze-dark-3">
      {/* Delete Confirmation Overlay */}
      {showDeleteConfirm && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="text-center p-4">
            <p className="text-sm text-white mb-4">Delete this agent?</p>
            <div className="flex gap-2 justify-center">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 text-sm text-white/70 hover:text-white bg-white/10 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                className="px-4 py-2 text-sm text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {isEditing ? (
            <input
              ref={inputRef}
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onBlur={handleSave}
              onKeyDown={handleKeyDown}
              className="flex-1 min-w-0 bg-transparent border-b border-white/30 text-sm font-medium text-white outline-none focus:border-violet-500"
            />
          ) : (
            <h3
              className="truncate text-sm font-medium text-white cursor-pointer hover:text-violet-300 transition-colors"
              onClick={() => setIsEditing(true)}
              title="Click to edit name"
            >
              {workflow.name}
            </h3>
          )}
          {!isEditing && (
            <button
              onClick={() => setIsEditing(true)}
              className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-white/10 rounded"
              title="Edit name"
            >
              <PencilEdit01Icon className="h-3 w-3 text-bytebot-bronze-dark-11" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 ml-2">
          <span
            className={`h-2 w-2 rounded-full ${statusColors[workflow.status]}`}
          />
          <span className="text-xs text-bytebot-bronze-dark-11">
            {statusLabels[workflow.status]}
          </span>
        </div>
      </div>

      {/* Desktop Preview - Live VNC stream with lazy loading */}
      <Link href={`/workflow/${workflow.id}`}>
        <div className="relative aspect-video overflow-hidden bg-black">
          {/* Loading state */}
          {isVisible && !iframeLoaded && !iframeError && (workflow.desktopService || workflow.uiUrl) && (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
              <div className="flex flex-col items-center gap-2">
                <Loading03Icon className="h-6 w-6 text-amber-500 animate-spin" />
                <span className="text-xs text-white/40">Connecting...</span>
              </div>
            </div>
          )}

          {/* Live VNC iframe - lazy loaded when visible, stable connection */}
          {isVisible && iframeSrc ? (
            <iframe
              key={`vnc-${workflow.id}`}
              src={iframeSrc}
              className={`h-full w-full pointer-events-none ${iframeLoaded && !iframeError ? 'opacity-100' : 'opacity-0'}`}
              title={`${workflow.name} desktop preview`}
              onLoad={handleIframeLoad}
              onError={handleIframeError}
              sandbox="allow-same-origin allow-scripts"
            />
          ) : isVisible && dockerIframeSrc ? (
            <iframe
              key={`vnc-docker-${workflow.id}`}
              src={dockerIframeSrc}
              className={`h-full w-full pointer-events-none ${iframeLoaded && !iframeError ? 'opacity-100' : 'opacity-0'}`}
              title={`${workflow.name} desktop preview`}
              onLoad={handleIframeLoad}
              onError={handleIframeError}
              sandbox="allow-same-origin allow-scripts"
            />
          ) : (
            /* Fallback placeholder when not visible or no desktop available */
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
              <div className="relative w-3/4 aspect-[16/10] rounded-lg border border-white/20 bg-gradient-to-b from-slate-700/50 to-slate-800/50 shadow-lg overflow-hidden">
                <div className="absolute inset-1 rounded bg-gradient-to-br from-cyan-900/30 via-slate-800 to-purple-900/20">
                  <div className="absolute bottom-0 left-0 right-0 h-2 bg-slate-700/80 flex items-center px-1 gap-0.5">
                    <div className="w-1.5 h-1 rounded-sm bg-cyan-500/60"></div>
                    <div className="w-1.5 h-1 rounded-sm bg-orange-500/40"></div>
                  </div>
                </div>
              </div>
              <div className="w-4 h-2 bg-gradient-to-b from-slate-600 to-slate-700 rounded-b-sm"></div>
              <div className="w-8 h-1 bg-gradient-to-b from-slate-600 to-slate-700 rounded-b"></div>
            </div>
          )}

          {/* Error state overlay with retry */}
          {iframeError && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 cursor-pointer"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleRetry();
              }}
            >
              <div className="text-center">
                <div className="text-xs text-white/40 mb-1">Connection issue</div>
                <span className="text-[10px] text-white/30 hover:text-white/50">Click to retry</span>
              </div>
            </div>
          )}

          {/* Status indicator */}
          <div className="absolute top-2 right-2">
            <div className={`w-2 h-2 rounded-full shadow-lg ${
              workflow.status === 'running' ? 'bg-green-400 animate-pulse' :
              workflow.status === 'error' ? 'bg-red-400' :
              workflow.status === 'pending' ? 'bg-yellow-400 animate-pulse' :
              'bg-blue-400'
            }`}></div>
          </div>

          {/* Hover Overlay */}
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
            <span className="rounded-full bg-white/20 px-4 py-2 text-sm font-medium text-white backdrop-blur">
              Open Desktop
            </span>
          </div>
        </div>
      </Link>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-white/10 px-4 py-3">
        <div className="text-xs text-bytebot-bronze-dark-11">
          <span className="text-white">{workflow.tasksCompleted}</span>
          {workflow.tasksTotal > 0 && ` / ${workflow.tasksTotal}`} tasks
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onToggle?.(workflow.id)}
            className="rounded-lg p-1.5 text-bytebot-bronze-dark-11 hover:bg-white/10 hover:text-white"
            title={workflow.status === "running" ? "Pause" : "Start"}
          >
            {workflow.status === "running" ? (
              <PauseIcon className="h-4 w-4" />
            ) : (
              <PlayIcon className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={() => onDuplicate?.(workflow.id)}
            className="rounded-lg p-1.5 text-bytebot-bronze-dark-11 hover:bg-white/10 hover:text-white"
            title="Duplicate"
          >
            <Copy01Icon className="h-4 w-4" />
          </button>
          <button
            onClick={() => onSettings?.(workflow.id)}
            className="rounded-lg p-1.5 text-bytebot-bronze-dark-11 hover:bg-white/10 hover:text-white"
            title="Settings"
          >
            <Settings02Icon className="h-4 w-4" />
          </button>
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded-lg p-1.5 text-bytebot-bronze-dark-11 hover:bg-red-500/20 hover:text-red-400"
            title="Delete"
          >
            <Delete02Icon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AddWorkflowCard({ onClick, loading }: { onClick?: () => void; loading?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="relative flex aspect-[4/3] items-center justify-center rounded-xl bg-transparent transition-all hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed group"
    >
      {/* Default dashed border */}
      <svg
        className="absolute inset-0 w-full h-full rounded-xl opacity-100 group-hover:opacity-0 transition-opacity"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="none"
      >
        <rect
          x="1"
          y="1"
          width="100%"
          height="100%"
          rx="12"
          ry="12"
          fill="none"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="2"
          strokeDasharray="8 6"
          style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }}
        />
      </svg>
      {/* Gradient dashed border on hover */}
      <svg
        className="absolute inset-0 w-full h-full rounded-xl opacity-0 group-hover:opacity-100 transition-opacity"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="addAgentGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d97706" />
            <stop offset="25%" stopColor="#ea580c" />
            <stop offset="75%" stopColor="#0d9488" />
            <stop offset="100%" stopColor="#0891b2" />
          </linearGradient>
        </defs>
        <rect
          x="1"
          y="1"
          width="100%"
          height="100%"
          rx="12"
          ry="12"
          fill="none"
          stroke="url(#addAgentGradient)"
          strokeWidth="2"
          strokeDasharray="8 6"
          style={{ width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' }}
        />
      </svg>
      <div className="text-center relative z-10">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-white/10 group-hover:gradient-highlight transition-all relative overflow-hidden">
          {/* Gradient background on hover */}
          <div className="absolute inset-0 rounded-full opacity-0 group-hover:opacity-100 transition-opacity gradient-highlight" />
          {loading ? (
            <span className="text-lg text-white animate-spin relative z-10">⟳</span>
          ) : (
            <span className="text-2xl text-white relative z-10">+</span>
          )}
        </div>
        <p className="text-sm font-medium text-bytebot-bronze-dark-11 group-hover:text-white transition-colors">
          {loading ? "Spawning..." : "Add Agent"}
        </p>
      </div>
    </button>
  );
}
