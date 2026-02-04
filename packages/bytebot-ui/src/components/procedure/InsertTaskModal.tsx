'use client';

import React, { useState, useMemo } from 'react';
import { X, BookOpen, Search, Plus, Globe } from 'lucide-react';
import type { TaskProcedure } from '@/types/procedure';

interface InsertTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: TaskProcedure[];
  onInsert: (taskId: string) => void;
  onCreateNew: () => void;
}

export function InsertTaskModal({
  isOpen,
  onClose,
  tasks,
  onInsert,
  onCreateNew
}: InsertTaskModalProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTasks = useMemo(() => {
    if (!searchQuery.trim()) return tasks.filter(t => t.status === 'published');
    const query = searchQuery.toLowerCase();
    return tasks.filter(t => 
      t.status === 'published' && (
        t.title.toLowerCase().includes(query) ||
        t.category?.toLowerCase().includes(query) ||
        t.steps.some(s => s.instruction.toLowerCase().includes(query))
      )
    );
  }, [tasks, searchQuery]);

  if (!isOpen) return null;

  const handleInsert = (taskId: string) => {
    onInsert(taskId);
    setSearchQuery('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      
      {/* Modal */}
      <div className="relative bg-[#1a1a1c] border border-white/10 rounded-2xl w-full max-w-lg shadow-2xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <BookOpen size={18} className="text-purple-400" />
            <h2 className="text-lg font-semibold text-white">Insert Task</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-zinc-800 rounded-lg transition-colors"
          >
            <X size={18} className="text-zinc-500" />
          </button>
        </div>

        {/* Search */}
        <div className="p-4 border-b border-white/[0.06]">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg pl-10 pr-4 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
              autoFocus
            />
          </div>
        </div>

        {/* Task list */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredTasks.length === 0 ? (
            <div className="text-center py-8">
              <BookOpen size={32} className="mx-auto text-zinc-700 mb-3" />
              <p className="text-sm text-zinc-500 mb-4">
                {searchQuery 
                  ? 'No tasks match your search'
                  : 'No published tasks yet'}
              </p>
              <button
                onClick={() => {
                  onClose();
                  onCreateNew();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm text-purple-400 hover:text-purple-300 hover:bg-purple-500/10 rounded-lg transition-colors"
              >
                <Plus size={14} /> Create a task
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTasks.map(task => (
                <TaskItem
                  key={task.id}
                  task={task}
                  onSelect={() => handleInsert(task.id)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/[0.06] flex justify-between items-center">
          <button
            onClick={() => {
              onClose();
              onCreateNew();
            }}
            className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white transition-colors"
          >
            <Plus size={14} /> Create new task
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-zinc-400 hover:text-white transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function TaskItem({ task, onSelect }: { task: TaskProcedure; onSelect: () => void }) {
  const systems = task.steps
    .map(s => s.system?.name || s.system?.url)
    .filter(Boolean) as string[];
  const uniqueSystems = [...new Set(systems)];

  return (
    <button
      onClick={onSelect}
      className="w-full text-left p-3 bg-zinc-900/30 hover:bg-zinc-900/50 border border-zinc-800/50 hover:border-zinc-700/50 rounded-lg transition-colors group"
    >
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-white truncate">{task.title}</span>
            {task.category && task.category !== 'other' && (
              <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-zinc-800 text-zinc-400 uppercase">
                {task.category.replace('-', ' ')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1 text-xs text-zinc-500">
            <span>{task.steps.length} step{task.steps.length !== 1 ? 's' : ''}</span>
            {uniqueSystems.length > 0 && (
              <>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Globe size={10} />
                  {uniqueSystems.slice(0, 2).join(', ')}
                  {uniqueSystems.length > 2 && ` +${uniqueSystems.length - 2}`}
                </span>
              </>
            )}
          </div>
        </div>
        <span className="px-2 py-1 text-xs text-purple-400 opacity-0 group-hover:opacity-100 transition-opacity">
          Insert
        </span>
      </div>
    </button>
  );
}

export default InsertTaskModal;
