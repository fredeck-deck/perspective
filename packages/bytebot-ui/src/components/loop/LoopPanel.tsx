"use client";

/**
 * LoopPanel Component
 * 
 * Displays the Loop state in an accordion format.
 * This is the visual representation of the Loop - the source of truth.
 */

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ChevronRight, 
  ChevronDown,
  Globe,
  MessageSquare,
  Headphones,
  FileText,
  Cpu,
  Settings,
  MoreHorizontal,
  Plus,
  GripVertical
} from "lucide-react";
import { Loop, Surface, SURFACE_METADATA, ACTION_TYPE_METADATA } from "@/types/loop";
import { isLoopStructurallyValid } from "@/validators/loop";

interface LoopPanelProps {
  loop: Loop;
  onStepClick?: (stepId: string) => void;
  onActionClick?: (stepId: string, actionId: string) => void;
  className?: string;
  editable?: boolean;
}

export function LoopPanel({
  loop,
  onStepClick,
  onActionClick,
  className = "",
  editable = false
}: LoopPanelProps) {
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  const isValid = isLoopStructurallyValid(loop);

  const toggleStep = (stepId: string) => {
    setExpandedSteps(prev => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  };

  const getSurfaceIcon = (surface: Surface) => {
    switch (surface) {
      case "Notion":
        return <FileText size={14} />;
      case "Slack":
        return <MessageSquare size={14} />;
      case "Zendesk":
        return <Headphones size={14} />;
      case "Browser":
        return <Globe size={14} />;
      case "Logic":
        return <Cpu size={14} />;
      case "System":
        return <Settings size={14} />;
      default:
        return <Globe size={14} />;
    }
  };

  return (
    <div className={`bg-[#111113] rounded-xl border border-zinc-800 overflow-hidden ${className}`}>
      {/* Header */}
      <div className="px-5 py-4 border-b border-zinc-800">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              {loop.goal || "Untitled Loop"}
            </h3>
            <div className="flex items-center gap-3 mt-1">
              <span className={`text-[10px] uppercase tracking-wider px-2 py-0.5 rounded ${
                loop.status === "deployed" 
                  ? "bg-green-500/10 text-green-400" 
                  : loop.status === "paused"
                  ? "bg-amber-500/10 text-amber-400"
                  : "bg-zinc-800 text-zinc-400"
              }`}>
                {loop.status}
              </span>
              {loop.cadence && (
                <span className="text-xs text-zinc-500">{loop.cadence}</span>
              )}
            </div>
          </div>
          
          {/* Validity Indicator */}
          <div className={`w-2 h-2 rounded-full ${isValid ? "bg-green-500" : "bg-amber-500"}`} 
               title={isValid ? "Loop is valid" : "Loop needs more steps or surfaces"} />
        </div>
      </div>

      {/* Steps List */}
      <div className="divide-y divide-zinc-800/50">
        {loop.steps.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-sm text-zinc-500">No steps yet</p>
            <p className="text-xs text-zinc-600 mt-1">
              Describe your workflow in chat to add steps
            </p>
          </div>
        ) : (
          loop.steps.map((step, index) => {
            const isExpanded = expandedSteps.has(step.id);
            const surfaceMeta = SURFACE_METADATA[step.surface];

            return (
              <div key={step.id} className="group">
                {/* Step Row */}
                <div
                  className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-800/30 cursor-pointer transition-colors"
                  onClick={() => {
                    toggleStep(step.id);
                    onStepClick?.(step.id);
                  }}
                >
                  {/* Drag Handle (if editable) */}
                  {editable && (
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity cursor-grab">
                      <GripVertical size={14} className="text-zinc-600" />
                    </div>
                  )}

                  {/* Expand/Collapse */}
                  <div className="text-zinc-500">
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </div>

                  {/* Step Number */}
                  <div className="w-6 h-6 rounded-md bg-zinc-800 flex items-center justify-center text-xs text-zinc-400 font-mono">
                    {index + 1}
                  </div>

                  {/* Step Title */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white truncate">{step.name}</p>
                  </div>

                  {/* Surface Badge */}
                  <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs ${surfaceMeta.color} text-white`}>
                    {getSurfaceIcon(step.surface)}
                    <span>{step.surface}</span>
                  </div>

                  {/* Action Count */}
                  <span className="text-xs text-zinc-500">
                    {step.actions.length} action{step.actions.length !== 1 ? "s" : ""}
                  </span>

                  {/* Guidance Indicator */}
                  {step.guidance && step.guidance.length > 0 && (
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500" title="Has guidance" />
                  )}

                  {/* More Menu */}
                  <button
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-700 rounded transition-all"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreHorizontal size={14} className="text-zinc-500" />
                  </button>
                </div>

                {/* Expanded Actions */}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="pl-16 pr-4 pb-3 space-y-2">
                        {step.actions.length === 0 ? (
                          <p className="text-xs text-zinc-600 italic">No actions defined</p>
                        ) : (
                          step.actions.map((action, actionIndex) => {
                            const actionMeta = ACTION_TYPE_METADATA[action.type];
                            return (
                              <div
                                key={action.id}
                                className="flex items-start gap-3 py-2 px-3 bg-zinc-800/30 rounded-lg hover:bg-zinc-800/50 transition-colors cursor-pointer"
                                onClick={() => onActionClick?.(step.id, action.id)}
                              >
                                {/* Action Number */}
                                <span className="text-[10px] text-zinc-600 font-mono mt-0.5">
                                  {index + 1}.{actionIndex + 1}
                                </span>

                                {/* Action Content */}
                                <div className="flex-1 min-w-0">
                                  <p className="text-xs text-zinc-300 leading-relaxed">
                                    {action.description}
                                  </p>
                                  
                                  {/* Constraints */}
                                  {action.constraints && action.constraints.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1">
                                      {action.constraints.map((c, i) => (
                                        <span key={i} className="text-[10px] text-zinc-500 bg-zinc-800 px-1.5 py-0.5 rounded">
                                          {c}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* Action Type */}
                                <span className={`text-[10px] uppercase tracking-wider ${actionMeta.color}`}>
                                  {action.type}
                                </span>
                              </div>
                            );
                          })
                        )}

                        {/* Add Action Button (if editable) */}
                        {editable && (
                          <button className="flex items-center gap-2 w-full py-2 px-3 text-xs text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/30 rounded-lg transition-colors">
                            <Plus size={12} />
                            Add action
                          </button>
                        )}

                        {/* Step Guidance */}
                        {step.guidance && step.guidance.length > 0 && (
                          <div className="pt-2 border-t border-zinc-800/50">
                            <p className="text-[10px] text-zinc-600 uppercase tracking-wider mb-1.5">Guidance</p>
                            {step.guidance.map((g, i) => (
                              <p key={i} className="text-xs text-zinc-500 italic">
                                {g.content}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Stats */}
      <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-900/30">
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>
            {loop.steps.length} step{loop.steps.length !== 1 ? "s" : ""} • {
              loop.steps.reduce((sum, s) => sum + s.actions.length, 0)
            } action{loop.steps.reduce((sum, s) => sum + s.actions.length, 0) !== 1 ? "s" : ""}
          </span>
          <span>
            {[...new Set(loop.steps.map(s => s.surface))].length} system{
              [...new Set(loop.steps.map(s => s.surface))].length !== 1 ? "s" : ""
            }
          </span>
        </div>
      </div>
    </div>
  );
}

export default LoopPanel;
