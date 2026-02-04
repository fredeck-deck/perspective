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

export const dynamic = "force-dynamic";

// Convert UI URL (port X992) to Agent API URL (port X991)
function getAgentApiUrl(uiUrl: string): string {
  // Replace the last digit of the port: 19992 -> 19991, 29992 -> 29991, etc.
  return uiUrl.replace(/(\d{4})2(\/|$)/, "$11$2");
}

async function checkHealth(agentUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${agentUrl}/tasks/models`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    return false;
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

    // Check health of all instances in parallel
    const healthChecks = await Promise.all(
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

        return {
          ...inst,
          healthy: await checkHealth(agentUrl),
        };
      })
    );

    // Return only healthy instances
    const healthyInstances = healthChecks
      .filter((inst) => inst.healthy)
      .map(({ healthy, ...rest }) => {
        void healthy; // suppress unused warning
        return rest;
      });

    return NextResponse.json(healthyInstances);
  } catch (error) {
    console.error("Error checking health:", error);
    return NextResponse.json([]);
  }
}
