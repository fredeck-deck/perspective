import React from "react";
import { Task, TaskStatus } from "@/types";
import { format } from "date-fns";
import { capitalizeFirstChar } from "@/utils/stringUtils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Tick02Icon,
  CancelCircleIcon,
  AlertCircleIcon,
} from "@hugeicons/core-free-icons";
import { Loader } from "@/components/ui/loader";
import Link from "next/link";

interface TaskItemProps {
  task: Task;
}

interface StatusIconConfig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon?: any; // HugeIcons IconSvgObject type
  color?: string;
  useLoader?: boolean;
}

const STATUS_CONFIGS: Record<TaskStatus, StatusIconConfig> = {
  [TaskStatus.COMPLETED]: {
    icon: Tick02Icon,
    color: "text-bytebot-green-8",
  },
  [TaskStatus.RUNNING]: {
    useLoader: true,
  },
  [TaskStatus.NEEDS_HELP]: {
    icon: AlertCircleIcon,
    color: "text-[#FF9D00]",
  },
  [TaskStatus.PENDING]: {
    useLoader: true,
  },
  [TaskStatus.FAILED]: {
    icon: AlertCircleIcon,
    color: "text-bytebot-red-light-9",
  },
  [TaskStatus.NEEDS_REVIEW]: {
    icon: AlertCircleIcon,
    color: "text-[#FF9D00]",
  },
  [TaskStatus.CANCELLED]: {
    icon: CancelCircleIcon,
    color: "text-bytebot-bronze-light-10",
  },
};

export const TaskItem: React.FC<TaskItemProps> = ({ task }) => {
  const [isLooping, setIsLooping] = React.useState<boolean>(false);

  React.useEffect(() => {
    const compute = () => {
      try {
        const active = localStorage.getItem("loop-active-task");
        setIsLooping(active === task.id);
      } catch {
        setIsLooping(false);
      }
    };
    compute();
    const onStorage = () => compute();
    const onLoopChanged = () => compute();
    window.addEventListener("storage", onStorage);
    window.addEventListener("bytebot-loop-changed", onLoopChanged as EventListener);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("bytebot-loop-changed", onLoopChanged as EventListener);
    };
  }, [task.id]);

  const toggleLoop = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const next = !isLooping;
    setIsLooping(next);
    try {
      if (next) {
        // allow only one looping task at a time
        const currentActive = localStorage.getItem("loop-active-task");
        if (currentActive && currentActive !== task.id) {
          localStorage.removeItem(`loop-task:${currentActive}`);
        }
        localStorage.setItem("loop-active-task", task.id);
        localStorage.setItem(`loop-task:${task.id}`, "true");
        window.dispatchEvent(new Event("bytebot-loop-changed"));
        // If task is already in a terminal state, immediately spawn a new one
        const isTerminal =
          task.status === "COMPLETED" ||
          task.status === "CANCELLED" ||
          task.status === "FAILED";
        if (isTerminal) {
          const { startTask, fetchModels } = await import("@/utils/taskUtils");
          const models = await fetchModels();
          const sameModel =
            models.find((m) => m.name === task.model?.name) ||
            models.find((m) => m.provider === task.model?.provider) ||
            models[0];
          if (!sameModel) {
            console.warn("No models available to loop task");
            return;
          }
          const created = await startTask({
            description: task.description,
            model: sameModel,
          });
          // Transfer loop state to the newly created task so chaining continues
          if (created && created.id) {
            const newId = created.id;
            localStorage.removeItem(`loop-task:${task.id}`);
            localStorage.setItem("loop-active-task", newId);
            localStorage.setItem(`loop-task:${newId}`, "true");
            localStorage.setItem(
              "loop-signature",
              JSON.stringify({
                description: task.description,
                modelName: sameModel.name,
                provider: sameModel.provider,
              }),
            );
            window.dispatchEvent(new Event("bytebot-loop-changed"));
          }
        }
      } else {
        localStorage.removeItem(`loop-task:${task.id}`);
        if (localStorage.getItem("loop-active-task") === task.id) {
          localStorage.removeItem("loop-active-task");
        }
        window.dispatchEvent(new Event("bytebot-loop-changed"));
      }
    } catch {
      // ignore storage errors
    }
  };

  const onCancel = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const { cancelTask } = await import("@/utils/taskUtils");
      await cancelTask(task.id);
    } catch (err) {
      console.error("Failed to cancel task", err);
    }
  };
  // Format date to match the screenshot (e.g., "Today 9:13am" or "April 13, 2025, 12:01pm")
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const today = new Date();

    const isToday =
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear();

    const formatString = isToday ? `'Today' h:mma` : "MMMM d, yyyy h:mma";

    const formatted = format(date, formatString).toLowerCase();
    return capitalizeFirstChar(formatted);
  };

  const StatusIcon = ({ status }: { status: TaskStatus }) => {
    const config = STATUS_CONFIGS[status];
    if (!config) return null;

    const { icon, color, useLoader } = config;

    if (useLoader) {
      return (
        <div className="flex items-center justify-center">
          <Loader size={16} />
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center">
        <HugeiconsIcon icon={icon} className={`h-5 w-5 ${color}`} />
      </div>
    );
  };

  const showCancel =
    task.status === "PENDING" ||
    task.status === "RUNNING" ||
    task.status === "NEEDS_HELP" ||
    task.status === "NEEDS_REVIEW";

  return (
    <Link href={`/tasks/${task.id}`} className="block">
      <div className="bg-bytebot-bronze-light-2 border-bytebot-bronze-light-7 hover:bg-bytebot-bronze-light-3 flex min-h-24 items-start rounded-lg border p-5 transition-colors">
        <div className="mb-0.5 flex-1 space-y-2">
          <div className="flex items-center justify-between space-x-2">
            <div className="flex items-center space-x-2">
              <StatusIcon status={task.status} />
              <div className="text-byhtebot-bronze-dark-7 text-sm font-medium">
                {capitalizeFirstChar(task.description)}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={toggleLoop}
                className={`text-xs px-2 py-1 rounded border ${
                  isLooping
                    ? "bg-bytebot-bronze-light-a3 text-bytebot-bronze-light-12 border-transparent"
                    : "text-bytebot-bronze-dark-9 hover:bg-bytebot-bronze-light-a1"
                }`}
                aria-pressed={isLooping}
                aria-label={isLooping ? "Disable loop" : "Enable loop"}
              >
                {isLooping ? "Looping" : "Loop"}
              </button>
              {showCancel && (
                <button
                  onClick={onCancel}
                  className="text-xs px-2 py-1 rounded border text-red-600 hover:bg-red-50"
                  aria-label="Cancel task"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <div className="ml-7 flex items-center justify-start space-x-1.5 text-xs">
            <span className="text-bytebot-bronze-light-10">
              {formatDate(task.createdAt)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
};
