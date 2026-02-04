/**
 * Kubernetes API client for managing dynamic agent instances
 * 
 * This module replaces Docker socket-based instance management
 * with Kubernetes API calls for GKE deployment.
 */

// Types for Kubernetes resources
interface KubernetesMetadata {
  name: string;
  namespace: string;
  labels?: Record<string, string>;
}

interface KubernetesDeployment {
  apiVersion: string;
  kind: string;
  metadata: KubernetesMetadata;
  spec: {
    replicas: number;
    selector: { matchLabels: Record<string, string> };
    template: {
      metadata: { labels: Record<string, string> };
      spec: {
        containers: Array<{
          name: string;
          image: string;
          ports?: Array<{ containerPort: number; name?: string }>;
          env?: Array<{ name: string; value?: string; valueFrom?: unknown }>;
          resources?: {
            requests?: { memory?: string; cpu?: string };
            limits?: { memory?: string; cpu?: string };
          };
          securityContext?: { privileged?: boolean };
          volumeMounts?: Array<{ name: string; mountPath: string }>;
        }>;
        volumes?: Array<{
          name: string;
          emptyDir?: { medium?: string; sizeLimit?: string };
        }>;
        securityContext?: { runAsUser?: number };
        serviceAccountName?: string;
      };
    };
  };
}

interface KubernetesService {
  apiVersion: string;
  kind: string;
  metadata: KubernetesMetadata;
  spec: {
    type: string;
    ports: Array<{ port: number; targetPort: number; name?: string }>;
    selector: Record<string, string>;
  };
}

interface InstanceInfo {
  instanceId: string;
  desktopService: string;
  agentService: string;
  status: "running" | "pending" | "failed";
}

// Check if running in Kubernetes
export function isRunningInKubernetes(): boolean {
  return !!(
    process.env.KUBERNETES_SERVICE_HOST && 
    process.env.KUBERNETES_SERVICE_PORT
  );
}

// Get the namespace from environment or mounted service account
export function getNamespace(): string {
  return process.env.KUBERNETES_NAMESPACE || "perspective";
}

// Get Kubernetes API URL
function getKubernetesApiUrl(): string {
  const host = process.env.KUBERNETES_SERVICE_HOST || "kubernetes.default.svc";
  const port = process.env.KUBERNETES_SERVICE_PORT || "443";
  return `https://${host}:${port}`;
}

// Read service account token
async function getServiceAccountToken(): Promise<string> {
  if (typeof window !== "undefined") {
    throw new Error("Kubernetes API calls must be made server-side");
  }
  
  const fs = await import("fs/promises");
  const tokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token";
  return fs.readFile(tokenPath, "utf-8");
}

// Read CA certificate (for future use with proper TLS verification)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function getCACert(): Promise<string> {
  if (typeof window !== "undefined") {
    throw new Error("Kubernetes API calls must be made server-side");
  }
  
  const fs = await import("fs/promises");
  const caPath = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt";
  return fs.readFile(caPath, "utf-8");
}

// Make authenticated request to Kubernetes API
async function kubernetesRequest(
  method: string,
  path: string,
  body?: unknown
): Promise<Response> {
  const token = await getServiceAccountToken();
  const baseUrl = getKubernetesApiUrl();
  
  // Read CA certificate for proper TLS verification
  const fs = await import("fs/promises");
  const https = await import("https");
  
  let caCert: string | undefined;
  try {
    caCert = await fs.readFile("/var/run/secrets/kubernetes.io/serviceaccount/ca.crt", "utf-8");
  } catch {
    console.warn("Could not read CA cert, proceeding without verification");
  }
  
  // Create custom agent with CA cert
  const agent = new https.Agent({
    ca: caCert,
    rejectUnauthorized: !!caCert, // Only reject if we have CA
  });
  
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    // @ts-expect-error - Node.js specific option for custom agent
    agent,
  });
  
  return response;
}

// Generate unique instance ID
export function generateInstanceId(): string {
  return `inst-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}

// Create a Desktop deployment for an instance
// Note: GKE Autopilot doesn't support privileged containers, so desktop may have limited functionality
function createDesktopDeployment(instanceId: string, namespace: string, userId?: string): KubernetesDeployment {
  const labels: Record<string, string> = {
    app: "perspective-desktop",
    "instance-id": instanceId,
    component: "desktop",
    "managed-by": "perspective-ui",
  };
  
  // Add user-id label if provided
  if (userId) {
    labels["user-id"] = userId;
  }
  
  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: `perspective-desktop-${instanceId}`,
      namespace,
      labels,
    },
    spec: {
      replicas: 1,
      selector: {
        matchLabels: {
          app: "perspective-desktop",
          "instance-id": instanceId,
        },
      },
      template: {
        metadata: {
          labels: {
            app: "perspective-desktop",
            "instance-id": instanceId,
            component: "desktop",
            ...(userId && { "user-id": userId }),
          },
        },
        spec: {
          containers: [
            {
              name: "desktop",
              image: "northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-desktop:latest",
              ports: [{ containerPort: 9990, name: "vnc" }],
              env: [{ name: "DISPLAY", value: ":0" }],
              resources: {
                requests: { memory: "2Gi", cpu: "1000m" },
                limits: { memory: "4Gi", cpu: "2000m" },
              },
              volumeMounts: [{ name: "dshm", mountPath: "/dev/shm" }],
            },
          ],
          volumes: [
            {
              name: "dshm",
              emptyDir: { medium: "Memory", sizeLimit: "2Gi" },
            },
          ],
        },
      },
    },
  };
}

// Create a Desktop service for an instance
function createDesktopService(instanceId: string, namespace: string): KubernetesService {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: `perspective-desktop-${instanceId}`,
      namespace,
      labels: {
        app: "perspective-desktop",
        "instance-id": instanceId,
      },
    },
    spec: {
      type: "ClusterIP",
      ports: [{ port: 9990, targetPort: 9990, name: "vnc" }],
      selector: {
        app: "perspective-desktop",
        "instance-id": instanceId,
      },
    },
  };
}

// Create an Agent deployment for an instance
function createAgentDeployment(instanceId: string, namespace: string, userId?: string): KubernetesDeployment {
  const labels: Record<string, string> = {
    app: "perspective-agent",
    "instance-id": instanceId,
    component: "agent",
    "managed-by": "perspective-ui",
  };
  
  // Add user-id label if provided
  if (userId) {
    labels["user-id"] = userId;
  }
  
  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: `perspective-agent-${instanceId}`,
      namespace,
      labels,
    },
    spec: {
      replicas: 1,
      selector: {
        matchLabels: {
          app: "perspective-agent",
          "instance-id": instanceId,
        },
      },
      template: {
        metadata: {
          labels: {
            app: "perspective-agent",
            "instance-id": instanceId,
            component: "agent",
            ...(userId && { "user-id": userId }),
          },
        },
        spec: {
          containers: [
            {
              name: "agent",
              image: "northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-agent:latest",
              ports: [{ containerPort: 9991, name: "http" }],
              env: [
                {
                  name: "DATABASE_URL",
                  value: "postgresql://postgres:changeme-in-production@perspective-postgres:5432/bytebotdb",
                },
                {
                  name: "BYTEBOT_DESKTOP_BASE_URL",
                  value: `http://perspective-desktop-${instanceId}:9990`,
                },
                {
                  name: "ANTHROPIC_API_KEY",
                  valueFrom: {
                    secretKeyRef: {
                      name: "perspective-secrets",
                      key: "ANTHROPIC_API_KEY",
                    },
                  },
                },
                {
                  name: "OPENAI_API_KEY",
                  valueFrom: {
                    secretKeyRef: {
                      name: "perspective-secrets",
                      key: "OPENAI_API_KEY",
                    },
                  },
                },
              ],
              resources: {
                requests: { memory: "512Mi", cpu: "250m" },
                limits: { memory: "1Gi", cpu: "1000m" },
              },
            },
          ],
        },
      },
    },
  };
}

// Create an Agent service for an instance
function createAgentService(instanceId: string, namespace: string): KubernetesService {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: `perspective-agent-${instanceId}`,
      namespace,
      labels: {
        app: "perspective-agent",
        "instance-id": instanceId,
      },
    },
    spec: {
      type: "ClusterIP",
      ports: [{ port: 9991, targetPort: 9991, name: "http" }],
      selector: {
        app: "perspective-agent",
        "instance-id": instanceId,
      },
    },
  };
}

/**
 * Spawn a new agent instance in Kubernetes
 * @param userId - Optional user ID to associate the instance with
 */
export async function spawnInstance(userId?: string): Promise<{
  success: boolean;
  instanceId?: string;
  error?: string;
}> {
  if (!isRunningInKubernetes()) {
    return { success: false, error: "Not running in Kubernetes environment" };
  }

  const namespace = getNamespace();
  const instanceId = generateInstanceId();

  try {
    // Create Desktop deployment (with user ID if provided)
    const desktopDeployment = createDesktopDeployment(instanceId, namespace, userId);
    const desktopDeployRes = await kubernetesRequest(
      "POST",
      `/apis/apps/v1/namespaces/${namespace}/deployments`,
      desktopDeployment
    );
    if (!desktopDeployRes.ok) {
      throw new Error(`Failed to create desktop deployment: ${await desktopDeployRes.text()}`);
    }

    // Create Desktop service
    const desktopService = createDesktopService(instanceId, namespace);
    const desktopSvcRes = await kubernetesRequest(
      "POST",
      `/api/v1/namespaces/${namespace}/services`,
      desktopService
    );
    if (!desktopSvcRes.ok) {
      throw new Error(`Failed to create desktop service: ${await desktopSvcRes.text()}`);
    }

    // Create Agent deployment (with user ID if provided)
    const agentDeployment = createAgentDeployment(instanceId, namespace, userId);
    const agentDeployRes = await kubernetesRequest(
      "POST",
      `/apis/apps/v1/namespaces/${namespace}/deployments`,
      agentDeployment
    );
    if (!agentDeployRes.ok) {
      throw new Error(`Failed to create agent deployment: ${await agentDeployRes.text()}`);
    }

    // Create Agent service
    const agentService = createAgentService(instanceId, namespace);
    const agentSvcRes = await kubernetesRequest(
      "POST",
      `/api/v1/namespaces/${namespace}/services`,
      agentService
    );
    if (!agentSvcRes.ok) {
      throw new Error(`Failed to create agent service: ${await agentSvcRes.text()}`);
    }

    return { success: true, instanceId };
  } catch (error) {
    console.error("Failed to spawn instance:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to spawn instance",
    };
  }
}

/**
 * Delete an agent instance from Kubernetes
 */
export async function deleteInstance(instanceId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  if (!isRunningInKubernetes()) {
    return { success: false, error: "Not running in Kubernetes environment" };
  }

  const namespace = getNamespace();

  try {
    // Delete deployments
    await kubernetesRequest(
      "DELETE",
      `/apis/apps/v1/namespaces/${namespace}/deployments/perspective-desktop-${instanceId}`
    );
    await kubernetesRequest(
      "DELETE",
      `/apis/apps/v1/namespaces/${namespace}/deployments/perspective-agent-${instanceId}`
    );

    // Delete services
    await kubernetesRequest(
      "DELETE",
      `/api/v1/namespaces/${namespace}/services/perspective-desktop-${instanceId}`
    );
    await kubernetesRequest(
      "DELETE",
      `/api/v1/namespaces/${namespace}/services/perspective-agent-${instanceId}`
    );

    return { success: true };
  } catch (error) {
    console.error("Failed to delete instance:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete instance",
    };
  }
}

/**
 * List all running agent instances
 * @param userId - Optional user ID to filter instances by (if not provided, returns all instances)
 */
export async function listInstances(userId?: string): Promise<InstanceInfo[]> {
  if (!isRunningInKubernetes()) {
    return [];
  }

  const namespace = getNamespace();

  try {
    // Build label selector - always filter by managed-by, optionally by user-id
    let labelSelector = "managed-by=perspective-ui";
    if (userId) {
      labelSelector += `,user-id=${userId}`;
    }
    
    const response = await kubernetesRequest(
      "GET",
      `/apis/apps/v1/namespaces/${namespace}/deployments?labelSelector=${encodeURIComponent(labelSelector)}`
    );

    if (!response.ok) {
      console.error("Failed to list instances:", await response.text());
      return [];
    }

    const data = await response.json();
    const instances: InstanceInfo[] = [];
    const seenInstanceIds = new Set<string>();

    for (const deployment of data.items || []) {
      const instanceId = deployment.metadata?.labels?.["instance-id"];
      
      // Skip if no instanceId or already seen
      if (!instanceId || seenInstanceIds.has(instanceId)) continue;
      
      // Skip deployments with 0 replicas (scaled down)
      const desiredReplicas = deployment.spec?.replicas ?? 0;
      const availableReplicas = deployment.status?.availableReplicas ?? 0;
      
      if (desiredReplicas === 0 || availableReplicas === 0) {
        console.log(`Skipping scaled-down instance: ${instanceId}`);
        continue;
      }
      
      seenInstanceIds.add(instanceId);
      
      // Determine status based on deployment conditions
      let status: InstanceInfo["status"] = "pending";
      const conditions = deployment.status?.conditions || [];
      const availableCondition = conditions.find(
        (c: { type: string }) => c.type === "Available"
      );
      if (availableCondition?.status === "True") {
        status = "running";
      }

      instances.push({
        instanceId,
        desktopService: `perspective-desktop-${instanceId}`,
        agentService: `perspective-agent-${instanceId}`,
        status,
      });
    }

    return instances;
  } catch (error) {
    console.error("Failed to list instances:", error);
    return [];
  }
}
