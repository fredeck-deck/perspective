import { NextResponse } from "next/server";
import { isRunningInKubernetes, listInstances as listK8sInstances } from "@/lib/kubernetes";
import { getCurrentUser } from "@/lib/auth";

type Instance = {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
  instanceId?: string;
  desktopService?: string; // K8s service name for desktop
};

type TaskInfo = {
  id: string;
  description: string;
  status: string;
};

type InstanceWithTask = Instance & {
  latestTask?: TaskInfo | null;
};

export const dynamic = "force-dynamic";

// Convert UI URL (port X992) to Agent API URL (port X991)
function getAgentApiUrl(uiUrl: string): string {
  // Replace the last digit of the port: 19992 -> 19991, 29992 -> 29991, etc.
  return uiUrl.replace(/(\d{4})2(\/|$)/, "$11$2");
}

async function fetchLatestTask(agentUrl: string): Promise<TaskInfo | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${agentUrl}/tasks?limit=1`, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache"
      }
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    // Agent returns { tasks: [...] } or just [...] depending on version
    const tasks = Array.isArray(data) ? data : data?.tasks;
    if (Array.isArray(tasks) && tasks.length > 0) {
      const t = tasks[0];
      return {
        id: t.id,
        description: t.description,
        status: t.status,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const allInstances: Instance[] = [];

    // Get current user to filter instances
    const user = await getCurrentUser();
    const userId = user?.id;

    if (isRunningInKubernetes()) {
      // In Kubernetes, get only instances belonging to this user
      // Pass userId to filter - if no user, returns empty list (user must be logged in)
      const k8sInstances = await listK8sInstances(userId);
      
      // Use a counter for display names
      let instanceCounter = 1;
      for (const inst of k8sInstances) {
        allInstances.push({
          name: `Agent ${instanceCounter}`, // Use sequential numbering
          uiUrl: `http://${inst.agentService}:9991`,
          desktopUrl: `http://${inst.desktopService}:9990`,
          instanceId: inst.instanceId,
          desktopService: inst.desktopService, // K8s service name for VNC proxy
        });
        instanceCounter++;
      }
    } else {
      // Docker mode - check localhost ports
      const raw = process.env.NEXT_PUBLIC_INSTANCES;

      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          allInstances.push(...parsed);
        } catch {
          // fall through
        }
      }

      if (allInstances.length === 0) {
        // Generate all possible instances (1-9) - health check will filter out non-running ones
        for (let i = 1; i <= 9; i++) {
          const portBase = i * 10000;
          allInstances.push({
            name: `Instance ${i}`,
            uiUrl: `http://localhost:${portBase + 9992}`,
            desktopUrl: `http://localhost:${portBase + 9990}`,
          });
        }
      }
    }

    // Fetch latest task for each instance in parallel
    const results: InstanceWithTask[] = await Promise.all(
      allInstances.map(async (inst) => {
        // Determine the agent URL
        let agentUrl: string;
        if (isRunningInKubernetes()) {
          // In K8s, uiUrl is already the agent URL
          agentUrl = inst.uiUrl;
        } else {
          // In Docker, convert UI port to agent port
          agentUrl = getAgentApiUrl(inst.uiUrl).replace("localhost", "host.docker.internal");
        }
        
        const latestTask = await fetchLatestTask(agentUrl);
        return { ...inst, latestTask };
      })
    );

    return NextResponse.json(results);
  } catch (error) {
    console.error("Error fetching instances:", error);
    return NextResponse.json([]);
  }
}
