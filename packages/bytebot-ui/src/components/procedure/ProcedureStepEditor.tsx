'use client';

import React, { useState } from 'react';
import { 
  Trash2, 
  GripVertical, 
  ChevronDown, 
  ChevronRight,
  Link2,
  Plus,
  X,
  Globe,
  FileText,
  AlertCircle
} from 'lucide-react';
import type { ProcedureStep, StepInput, StepGuidance } from '@/types/procedure';

interface ProcedureStepEditorProps {
  step: ProcedureStep;
  index: number;
  onChange: (step: ProcedureStep) => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  context: 'loop' | 'task';
  isSelected?: boolean;
  onSelect?: (selected: boolean) => void;
  showSelection?: boolean;
  compact?: boolean;
  readOnly?: boolean;
}

export function ProcedureStepEditor({
  step,
  index,
  onChange,
  onDelete,
  context,
  isSelected = false,
  onSelect,
  showSelection = false,
  compact = false,
  readOnly = false
}: ProcedureStepEditorProps) {
  const [showGuidance, setShowGuidance] = useState(false);
  const [showInputs, setShowInputs] = useState(false);

  const updateStep = (updates: Partial<ProcedureStep>) => {
    if (readOnly) return;
    onChange({ ...step, ...updates });
  };

  const updateSystem = (field: 'name' | 'url', value: string) => {
    if (readOnly) return;
    onChange({
      ...step,
      system: {
        ...step.system,
        [field]: value
      }
    });
  };

  const updateGuidance = (updates: Partial<StepGuidance>) => {
    if (readOnly) return;
    onChange({
      ...step,
      guidance: {
        ...step.guidance,
        ...updates
      }
    });
  };

  const addGuidanceLink = () => {
    const links = step.guidance?.links || [];
    updateGuidance({ links: [...links, ''] });
  };

  const updateGuidanceLink = (idx: number, value: string) => {
    const links = [...(step.guidance?.links || [])];
    links[idx] = value;
    updateGuidance({ links });
  };

  const removeGuidanceLink = (idx: number) => {
    const links = (step.guidance?.links || []).filter((_, i) => i !== idx);
    updateGuidance({ links });
  };

  const addInput = () => {
    const inputs = step.inputs || [];
    onChange({
      ...step,
      inputs: [...inputs, { key: '', label: '', required: false }]
    });
  };

  const updateInput = (idx: number, updates: Partial<StepInput>) => {
    const inputs = [...(step.inputs || [])];
    inputs[idx] = { ...inputs[idx], ...updates };
    onChange({ ...step, inputs });
  };

  const removeInput = (idx: number) => {
    const inputs = (step.inputs || []).filter((_, i) => i !== idx);
    onChange({ ...step, inputs });
  };

  // Compact read-only view
  if (compact || readOnly) {
    return (
      <div className={`flex items-start gap-3 p-3 rounded-lg border transition-colors ${
        isSelected 
          ? 'bg-blue-500/10 border-blue-500/30' 
          : 'bg-zinc-900/50 border-zinc-800/50 hover:border-zinc-700/50'
      }`}>
        {showSelection && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={(e) => onSelect?.(e.target.checked)}
            className="mt-1 w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-blue-500 focus:ring-blue-500/20"
          />
        )}
        <div className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-medium bg-zinc-800 text-zinc-400">
          {index + 1}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-white truncate">{step.title || step.instruction || 'Untitled step'}</p>
          {step.instruction && step.title && (
            <p className="text-xs text-zinc-500 truncate mt-0.5">{step.instruction}</p>
          )}
          {step.system?.url && (
            <p className="text-xs text-zinc-600 mt-1 flex items-center gap-1">
              <Globe size={10} /> {step.system.url}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Full editor view
  return (
    <div className={`group rounded-xl border transition-all ${
      isSelected 
        ? 'bg-blue-500/5 border-blue-500/30' 
        : 'bg-zinc-900/30 border-zinc-800/50 hover:border-zinc-700/50'
    }`}>
      {/* Header */}
      <div className="flex items-start gap-3 p-4">
        {/* Drag handle + selection */}
        <div className="flex flex-col items-center gap-1 pt-0.5">
          {showSelection && (
            <input
              type="checkbox"
              checked={isSelected}
              onChange={(e) => onSelect?.(e.target.checked)}
              className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-blue-500 focus:ring-blue-500/20"
            />
          )}
          <div className="cursor-grab opacity-0 group-hover:opacity-100 transition-opacity">
            <GripVertical size={14} className="text-zinc-600" />
          </div>
        </div>

        {/* Step number */}
        <div className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-medium bg-zinc-800 text-zinc-400 flex-shrink-0">
          {index + 1}
        </div>

        {/* Main content */}
        <div className="flex-1 space-y-3">
          {/* Title */}
          <input
            type="text"
            value={step.title}
            onChange={(e) => updateStep({ title: e.target.value })}
            placeholder="Step title (optional)"
            className="w-full bg-transparent text-sm font-medium text-white placeholder-zinc-600 focus:outline-none"
          />

          {/* Instruction */}
          <textarea
            value={step.instruction}
            onChange={(e) => updateStep({ instruction: e.target.value })}
            placeholder="What should the agent do in this step?"
            rows={2}
            className="w-full bg-transparent text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none resize-none"
          />

          {/* System URL */}
          <div className="flex items-center gap-2">
            <Globe size={12} className="text-zinc-600 flex-shrink-0" />
            <input
              type="text"
              value={step.system?.url || ''}
              onChange={(e) => updateSystem('url', e.target.value)}
              placeholder="System URL (e.g., app.slack.com)"
              className="flex-1 bg-zinc-800/50 border border-zinc-700/50 rounded px-2 py-1 text-xs text-zinc-400 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
            />
          </div>

          {/* Expandable sections */}
          <div className="flex items-center gap-4 pt-1">
            {/* Guidance toggle */}
            <button
              onClick={() => setShowGuidance(!showGuidance)}
              className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              {showGuidance ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <FileText size={12} />
              Guidance
              {(step.guidance?.text || step.guidance?.links?.length) && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
              )}
            </button>

            {/* Inputs toggle (for tasks) */}
            {context === 'task' && (
              <button
                onClick={() => setShowInputs(!showInputs)}
                className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                {showInputs ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <AlertCircle size={12} />
                Inputs
                {step.inputs?.length && (
                  <span className="text-zinc-600">({step.inputs.length})</span>
                )}
              </button>
            )}
          </div>

          {/* Guidance section */}
          {showGuidance && (
            <div className="p-3 bg-zinc-900/50 rounded-lg space-y-3">
              <div>
                <label className="block text-[10px] text-zinc-500 uppercase tracking-wider mb-1">Notes</label>
                <textarea
                  value={step.guidance?.text || ''}
                  onChange={(e) => updateGuidance({ text: e.target.value })}
                  placeholder="Additional context or tips for the agent..."
                  rows={2}
                  className="w-full bg-zinc-800/50 border border-zinc-700/50 rounded px-2 py-1.5 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 resize-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] text-zinc-500 uppercase tracking-wider">Links</label>
                  <button
                    onClick={addGuidanceLink}
                    className="text-[10px] text-zinc-500 hover:text-white transition-colors"
                  >
                    + Add link
                  </button>
                </div>
                {(step.guidance?.links || []).map((link, idx) => (
                  <div key={idx} className="flex items-center gap-2 mb-1">
                    <Link2 size={10} className="text-zinc-600 flex-shrink-0" />
                    <input
                      type="text"
                      value={link}
                      onChange={(e) => updateGuidanceLink(idx, e.target.value)}
                      placeholder="https://..."
                      className="flex-1 bg-zinc-800/50 border border-zinc-700/50 rounded px-2 py-1 text-xs text-zinc-400 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                    />
                    <button
                      onClick={() => removeGuidanceLink(idx)}
                      className="p-0.5 text-zinc-600 hover:text-red-400 transition-colors"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Inputs section (for tasks) */}
          {showInputs && context === 'task' && (
            <div className="p-3 bg-zinc-900/50 rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-[10px] text-zinc-500 uppercase tracking-wider">Required Inputs</label>
                <button
                  onClick={addInput}
                  className="text-[10px] text-zinc-500 hover:text-white transition-colors flex items-center gap-1"
                >
                  <Plus size={10} /> Add input
                </button>
              </div>
              {(step.inputs || []).map((input, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={input.key}
                    onChange={(e) => updateInput(idx, { key: e.target.value })}
                    placeholder="Input key"
                    className="w-24 bg-zinc-800/50 border border-zinc-700/50 rounded px-2 py-1 text-xs text-zinc-400 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                  <input
                    type="text"
                    value={input.label || ''}
                    onChange={(e) => updateInput(idx, { label: e.target.value })}
                    placeholder="Label"
                    className="flex-1 bg-zinc-800/50 border border-zinc-700/50 rounded px-2 py-1 text-xs text-zinc-400 placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                  <label className="flex items-center gap-1 text-xs text-zinc-500">
                    <input
                      type="checkbox"
                      checked={input.required}
                      onChange={(e) => updateInput(idx, { required: e.target.checked })}
                      className="w-3 h-3 rounded border-zinc-600 bg-zinc-800"
                    />
                    Required
                  </label>
                  <button
                    onClick={() => removeInput(idx)}
                    className="p-0.5 text-zinc-600 hover:text-red-400 transition-colors"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {(!step.inputs || step.inputs.length === 0) && (
                <p className="text-xs text-zinc-600 italic">No inputs defined. Click &quot;Add input&quot; to require user input for this step.</p>
              )}
            </div>
          )}
        </div>

        {/* Delete button */}
        {onDelete && (
          <button
            onClick={onDelete}
            className="p-1.5 hover:bg-zinc-700 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
          >
            <Trash2 size={14} className="text-zinc-500 hover:text-red-400" />
          </button>
        )}
      </div>
    </div>
  );
}

export default ProcedureStepEditor;
