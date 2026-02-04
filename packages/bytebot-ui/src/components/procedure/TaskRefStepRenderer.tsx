'use client';

import React, { useState } from 'react';
import { 
  ChevronDown, 
  ChevronRight, 
  BookOpen, 
  ExternalLink,
  Globe
} from 'lucide-react';
import type { TaskRefStep, TaskProcedure, ProcedureStep } from '@/types/procedure';

interface TaskRefStepRendererProps {
  step: TaskRefStep;
  index: number;
  task: TaskProcedure | undefined;
  onEditTask?: (taskId: string) => void;
  onRemove?: () => void;
  isSelected?: boolean;
  onSelect?: (selected: boolean) => void;
  showSelection?: boolean;
}

export function TaskRefStepRenderer({
  step,
  index,
  task,
  onEditTask,
  onRemove,
  isSelected = false,
  onSelect,
  showSelection = false
}: TaskRefStepRendererProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const taskTitle = step.titleOverride || task?.title || 'Unknown Task';
  const stepCount = task?.steps.length || 0;
  const systems = task?.steps
    .map(s => s.system?.name || s.system?.url)
    .filter(Boolean) as string[] || [];
  const uniqueSystems = [...new Set(systems)];

  return (
    <div className={`rounded-xl border transition-all ${
      isSelected 
        ? 'bg-purple-500/5 border-purple-500/30' 
        : 'bg-zinc-900/30 border-zinc-800/50 hover:border-zinc-700/50'
    }`}>
      {/* Header */}
      <div 
        className="flex items-center gap-3 p-4 cursor-pointer"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        {showSelection && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={(e) => {
              e.stopPropagation();
              onSelect?.(e.target.checked);
            }}
            className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-purple-500 focus:ring-purple-500/20"
          />
        )}

        {/* Step number */}
        <div className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-medium bg-purple-500/20 text-purple-400 flex-shrink-0">
          {index + 1}
        </div>

        {/* Expand/collapse icon */}
        <div className="text-zinc-500">
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>

        {/* Task icon */}
        <BookOpen size={14} className="text-purple-400 flex-shrink-0" />

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-white truncate">
              Task: {taskTitle}
            </span>
            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-purple-500/20 text-purple-400">
              TASK REF
            </span>
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-xs text-zinc-500">
            <span>{stepCount} step{stepCount !== 1 ? 's' : ''}</span>
            {uniqueSystems.length > 0 && (
              <>
                <span>•</span>
                <span>{uniqueSystems.slice(0, 2).join(', ')}{uniqueSystems.length > 2 ? ` +${uniqueSystems.length - 2}` : ''}</span>
              </>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {onEditTask && task && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEditTask(task.id);
              }}
              className="px-2 py-1 text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-500/10 rounded transition-colors flex items-center gap-1"
            >
              <ExternalLink size={10} /> Edit Task
            </button>
          )}
          {onRemove && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="px-2 py-1 text-xs text-zinc-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {/* Expanded: show task steps */}
      {isExpanded && task && (
        <div className="px-4 pb-4 pt-0">
          <div className="ml-9 pl-4 border-l border-purple-500/20 space-y-2">
            {task.steps.map((taskStep, idx) => (
              <TaskStepPreview key={taskStep.id} step={taskStep} index={idx} />
            ))}
            {task.steps.length === 0 && (
              <p className="text-xs text-zinc-600 italic py-2">No steps defined in this task</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TaskStepPreview({ step, index }: { step: ProcedureStep; index: number }) {
  return (
    <div className="flex items-start gap-2 py-2">
      <div className="w-4 h-4 rounded flex items-center justify-center text-[9px] font-medium bg-zinc-800 text-zinc-500 flex-shrink-0 mt-0.5">
        {index + 1}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-zinc-400 truncate">
          {step.title || step.instruction || 'Untitled step'}
        </p>
        {step.system?.url && (
          <p className="text-[10px] text-zinc-600 flex items-center gap-1 mt-0.5">
            <Globe size={8} /> {step.system.url}
          </p>
        )}
      </div>
    </div>
  );
}

export default TaskRefStepRenderer;
