"use client";

import React, { useEffect, useState, useCallback } from "react";
import { TaskItem } from "@/components/tasks/TaskItem";
import { fetchTasks } from "@/utils/taskUtils";
import { Task, TaskStatus } from "@/types";
import { startTask, fetchModels } from "@/utils/taskUtils";
import { useWebSocket } from "@/hooks/useWebSocket";

interface TaskListProps {
  limit?: number;
  className?: string;
  title?: string;
  description?: string;
  showHeader?: boolean;
}

export const TaskList: React.FC<TaskListProps> = ({ 
  limit = 5, 
  className = "", 
  title = "Latest Tasks",
  description,
  showHeader = true,
}) => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // WebSocket handlers for real-time updates
  const handleTaskUpdate = useCallback((updatedTask: Task) => {
    setTasks(prev =>
      prev.map((task) => (task.id === updatedTask.id ? updatedTask : task)),
    );

    // Auto-loop logic: if this task is marked for looping and is in a terminal state,
    // immediately create a new task with the same description and model.
    try {
      const isTerminal =
        updatedTask.status === TaskStatus.COMPLETED ||
        updatedTask.status === TaskStatus.CANCELLED ||
        updatedTask.status === TaskStatus.FAILED;
      const looping = localStorage.getItem(`loop-task:${updatedTask.id}`) === "true";
      const activeId = localStorage.getItem("loop-active-task");
      if (isTerminal && looping && activeId === updatedTask.id) {
        // Determine a valid model to use (prefer the same one if available)
        (async () => {
          try {
            const models = await fetchModels();
            const sameModel =
              models.find((m) => m.name === updatedTask.model?.name) ||
              models.find((m) => m.provider === updatedTask.model?.provider) ||
              models[0];
            if (!sameModel) {
              console.warn("No models available to loop task");
              return;
            }
            const created = await startTask({
              description: updatedTask.description,
              model: sameModel,
            });
            // If we successfully created a new task, transfer the loop "active" marker
            if (created && created.id) {
              const newId = created.id;
              localStorage.removeItem(`loop-task:${updatedTask.id}`);
              localStorage.setItem("loop-active-task", newId);
              localStorage.setItem(`loop-task:${newId}`, "true");
              localStorage.setItem(
                "loop-signature",
                JSON.stringify({
                  description: updatedTask.description,
                  modelName: sameModel.name,
                  provider: sameModel.provider,
                }),
              );
              window.dispatchEvent(new Event("bytebot-loop-changed"));
            }
          } catch (err) {
            console.error("Failed to loop task", err);
          }
        })();
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleTaskCreated = useCallback((newTask: Task) => {
    setTasks((prev) => {
      const updated = [newTask, ...prev];
      return updated.slice(0, limit);
    });
    // If loop signature matches, adopt the new task as the active looping one
    try {
      const sigRaw = localStorage.getItem("loop-signature");
      if (!sigRaw) return;
      const sig = JSON.parse(sigRaw) as {
        description: string;
        modelName?: string;
        provider?: string;
      };
      const modelMatches =
        (sig.modelName && newTask.model?.name === sig.modelName) ||
        (sig.provider && newTask.model?.provider === sig.provider);
      if (newTask.description === sig.description && modelMatches) {
        const prevActive = localStorage.getItem("loop-active-task");
        if (prevActive && prevActive !== newTask.id) {
          localStorage.removeItem(`loop-task:${prevActive}`);
        }
        localStorage.setItem("loop-active-task", newTask.id);
        localStorage.setItem(`loop-task:${newTask.id}`, "true");
        window.dispatchEvent(new Event("bytebot-loop-changed"));
      }
    } catch {
      // ignore storage errors
    }
  }, [limit]);

  const handleTaskDeleted = useCallback((taskId: string) => {
    setTasks(prev => prev.filter(task => task.id !== taskId));
  }, []);

  // Initialize WebSocket for task list updates
  useWebSocket({
    onTaskUpdate: handleTaskUpdate,
    onTaskCreated: handleTaskCreated,
    onTaskDeleted: handleTaskDeleted,
  });

  useEffect(() => {
    const loadTasks = async () => {
      setIsLoading(true);
      try {
        const result = await fetchTasks({ limit });
        setTasks(result.tasks);
      } catch (error) {
        console.error("Failed to load tasks:", error);
      } finally {
        setIsLoading(false);
      }
    };

    loadTasks();
  }, [limit]);

  return (
    <div className={className}>
      {showHeader && (
        <div className="mb-6 flex flex-col gap-1">
          <h2 className="text-base font-medium">{title}</h2>
          <p className="text-sm text-bytebot-bronze-light-11">{description}</p>
        </div>
      )}
      
      {isLoading ? (
        <div className="p-4 text-center">
          <div className="animate-spin h-6 w-6 border-4 border-bytebot-bronze-light-5 border-t-bytebot-bronze rounded-full mx-auto mb-2"></div>
          <p className="text-gray-500 text-sm">Loading tasks...</p>
        </div>
      ) : tasks.length === 0 ? (
        <div className="p-4 text-center border border-dashed border-bytebot-bronze-light-5 rounded-lg">
          <p className="text-gray-500 text-sm">No tasks available</p>
          <p className="text-gray-400 text-xs mt-1">Your completed tasks will appear here</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} />
          ))}
        </div>
      )}
    </div>
  );
};
