'use client';

import React, { useState } from 'react';
import { X, BookOpen, ArrowRight, Copy } from 'lucide-react';
import type { ProcedureStep, TaskCategory } from '@/types/procedure';

interface MoveToTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  steps: ProcedureStep[];
  onMove: (taskTitle: string, category: TaskCategory, replaceWithRef: boolean) => void;
  onCopy: (taskTitle: string, category: TaskCategory) => void;
}

const CATEGORIES: { value: TaskCategory; label: string }[] = [
  { value: 'customer-ops', label: 'Customer Ops' },
  { value: 'collection', label: 'Collection' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'admin', label: 'Admin' },
  { value: 'other', label: 'Other' }
];

export function MoveToTaskModal({
  isOpen,
  onClose,
  steps,
  onMove,
  onCopy
}: MoveToTaskModalProps) {
  const [taskTitle, setTaskTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('other');
  const [replaceWithRef, setReplaceWithRef] = useState(true);

  if (!isOpen) return null;

  // Derive suggested title from steps
  const suggestedTitle = steps.length === 1 
    ? steps[0].title || steps[0].instruction.slice(0, 50)
    : `${steps.length} steps procedure`;

  const handleMove = () => {
    const title = taskTitle.trim() || suggestedTitle;
    onMove(title, category, replaceWithRef);
    resetAndClose();
  };

  const handleCopy = () => {
    const title = taskTitle.trim() || suggestedTitle;
    onCopy(title, category);
    resetAndClose();
  };

  const resetAndClose = () => {
    setTaskTitle('');
    setCategory('other');
    setReplaceWithRef(true);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={resetAndClose}
      />
      
      {/* Modal */}
      <div className="relative bg-[#1a1a1c] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <BookOpen size={18} className="text-purple-400" />
            <h2 className="text-lg font-semibold text-white">Move to Task Library</h2>
          </div>
          <button
            onClick={resetAndClose}
            className="p-1 hover:bg-zinc-800 rounded-lg transition-colors"
          >
            <X size={18} className="text-zinc-500" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {/* Selected steps preview */}
          <div className="p-3 bg-zinc-900/50 rounded-lg">
            <p className="text-xs text-zinc-500 uppercase tracking-wider mb-2">
              {steps.length} step{steps.length !== 1 ? 's' : ''} selected
            </p>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {steps.map((step, idx) => (
                <div key={step.id} className="flex items-center gap-2 text-xs">
                  <span className="w-4 h-4 rounded bg-zinc-800 text-zinc-500 flex items-center justify-center text-[9px]">
                    {idx + 1}
                  </span>
                  <span className="text-zinc-400 truncate">
                    {step.title || step.instruction.slice(0, 40) || 'Untitled'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Task title */}
          <div>
            <label className="block text-xs text-zinc-500 uppercase tracking-wider mb-1.5">
              Task Title
            </label>
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder={suggestedTitle}
              className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
              autoFocus
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs text-zinc-500 uppercase tracking-wider mb-1.5">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TaskCategory)}
              className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-zinc-600"
            >
              {CATEGORIES.map(cat => (
                <option key={cat.value} value={cat.value}>{cat.label}</option>
              ))}
            </select>
          </div>

          {/* Replace with ref option */}
          <label className="flex items-start gap-3 p-3 bg-zinc-900/30 rounded-lg cursor-pointer hover:bg-zinc-900/50 transition-colors">
            <input
              type="checkbox"
              checked={replaceWithRef}
              onChange={(e) => setReplaceWithRef(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-purple-500 focus:ring-purple-500/20"
            />
            <div>
              <p className="text-sm text-white">Replace steps with task reference</p>
              <p className="text-xs text-zinc-500 mt-0.5">
                The selected steps will be replaced with a reference to the new task in your loop.
              </p>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 p-4 border-t border-white/[0.06]">
          <button
            onClick={resetAndClose}
            className="px-4 py-2 text-sm text-zinc-400 hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-4 py-2 text-sm text-zinc-300 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors"
          >
            <Copy size={14} /> Copy to Library
          </button>
          <button
            onClick={handleMove}
            className="flex items-center gap-1.5 px-4 py-2 text-sm text-white bg-purple-600 hover:bg-purple-500 rounded-lg transition-colors"
          >
            <ArrowRight size={14} /> Move to Library
          </button>
        </div>
      </div>
    </div>
  );
}

export default MoveToTaskModal;
