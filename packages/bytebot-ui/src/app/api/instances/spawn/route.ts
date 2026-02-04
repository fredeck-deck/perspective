import { NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import { 
  isRunningInKubernetes, 
  spawnInstance as spawnK8sInstance 
} from "@/lib/kubernetes";
import { getCurrentUser } from "@/lib/auth";

const execAsync = promisify(exec);

// Check if Docker is available
async function isDockerAvailable(): Promise<boolean> {
  try {
    await execAsync("docker version", { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

// Find the next available instance number by checking which slots (2-9) aren't running
async function findNextInstanceNumber(): Promise<number> {
  try {
    const { stdout } = await execAsync("docker ps --format '{{.Names}}'");
    const containers = stdout.split("\n").filter(Boolean);
    
    // Find which instance numbers are currently running
    const runningInstances = new Set<number>();
    runningInstances.add(1); // Main instance is always considered "taken"
    
    for (const name of containers) {
      // Match patterns like bytebot-ui-2, bytebot-desktop-3, etc.
      const match = name.match(/bytebot-(?:ui|agent|desktop|postgres)-(\d+)/);
      if (match) {
        runningInstances.add(parseInt(match[1], 10));
      }
    }
    
    console.log("Running instances detected:", Array.from(runningInstances));
    
    // Find the first available slot from 2-9
    for (let i = 2; i <= 9; i++) {
      if (!runningInstances.has(i)) {
        console.log(`Found available slot: ${i}`);
        return i;
      }
    }
    
    // All slots 2-9 are taken
    console.log("All slots 2-9 are taken");
    return -1;
  } catch (error) {
    console.error("Error finding next instance number:", error);
    return 2; // Default to instance 2 if we can't determine
  }
}

// Calculate ports for a given instance number
function getPortsForInstance(instanceNum: number): { ui: number; agent: number; desktop: number; postgres: number } {
  const base = instanceNum * 10000;
  return {
    desktop: base + 9990,
    agent: base + 9991,
    ui: base + 9992,
    postgres: base + 5432,
  };
}

export async function POST() {
  try {
    // Get current user for user-specific instances
    const user = await getCurrentUser();
    const userId = user?.id;
    
    // Check if running in Kubernetes
    if (isRunningInKubernetes()) {
      console.log(`Running in Kubernetes, spawning instance for user: ${userId || 'anonymous'}`);
      const result = await spawnK8sInstance(userId);
      
      if (result.success) {
        return NextResponse.json({
          success: true,
          instanceId: result.instanceId,
          message: `Instance ${result.instanceId} spawned in Kubernetes`,
        });
      } else {
        return NextResponse.json(
          { 
            success: false, 
            error: result.error || "Failed to spawn instance in Kubernetes"
          },
          { status: 500 }
        );
      }
    }

    // Check if Docker is available (for local/VM deployment)
    const dockerAvailable = await isDockerAvailable();
    if (!dockerAvailable) {
      return NextResponse.json(
        { 
          success: false, 
          error: "DOCKER_NOT_AVAILABLE",
          message: "Agent spawning requires Docker or Kubernetes. This feature is only available when running locally with Docker or in a Kubernetes cluster."
        },
        { status: 503 }
      );
    }

    const instanceNum = await findNextInstanceNumber();
    
    // Check if all slots are taken
    if (instanceNum === -1) {
      return NextResponse.json(
        { 
          success: false, 
          error: "Maximum number of instances reached (9). Please delete an existing instance first." 
        },
        { status: 400 }
      );
    }
    
    const ports = getPortsForInstance(instanceNum);
    const composeFile = `docker-compose.instance${instanceNum}.yml`;
    const projectName = `bytebot${instanceNum}`;
    
    // Use mounted path if inside container, otherwise use host path
    const dockerDir = process.env.NODE_ENV === "production" ? "/bytebot2/docker" : "/Users/yg/bytebot2/docker";
    
    console.log(`Spawning instance ${instanceNum} using ${composeFile} with project ${projectName}...`);
    console.log(`Docker directory: ${dockerDir}`);
    
    try {
      // Try docker compose (new syntax) with project name
      const command = `cd ${dockerDir} && docker compose -p ${projectName} -f ${composeFile} up -d 2>&1`;
      
      console.log(`Executing: ${command}`);
      
      const { stdout, stderr } = await execAsync(command, { timeout: 120000 });
      
      console.log("Docker compose stdout:", stdout);
      if (stderr) console.log("Docker compose stderr:", stderr);
      
      // Wait a moment for containers to start
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Verify containers are running
      const { stdout: psOutput } = await execAsync(`docker ps --format '{{.Names}}' | grep -E 'bytebot-(ui|agent|desktop|postgres)-${instanceNum}' || true`);
      const runningContainers = psOutput.split("\n").filter(Boolean);
      
      console.log(`Containers started for instance ${instanceNum}:`, runningContainers);
      
      if (runningContainers.length === 0) {
        throw new Error("No containers started - check docker compose logs");
      }
      
      return NextResponse.json({
        success: true,
        instanceNum,
        ports,
        containers: runningContainers,
        message: `Instance ${instanceNum} started successfully with ${runningContainers.length} containers`,
      });
    } catch (composeError) {
      console.error("Docker compose failed:", composeError);
      
      // Fallback: try with docker-compose (old syntax)
      try {
        const fallbackCommand = `cd ${dockerDir} && docker-compose -p ${projectName} -f ${composeFile} up -d 2>&1`;
        console.log(`Trying fallback command: ${fallbackCommand}`);
        
        const { stdout, stderr } = await execAsync(fallbackCommand, { timeout: 120000 });
        console.log("Fallback stdout:", stdout);
        if (stderr) console.log("Fallback stderr:", stderr);
        
        return NextResponse.json({
          success: true,
          instanceNum,
          ports,
          message: `Instance ${instanceNum} started with fallback command`,
        });
      } catch (fallbackError) {
        console.error("Fallback also failed:", fallbackError);
        throw composeError; // Throw original error
      }
    }
  } catch (error) {
    console.error("Failed to spawn instance:", error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : "Failed to spawn instance" 
      },
      { status: 500 }
    );
  }
}
