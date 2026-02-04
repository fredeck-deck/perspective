import { NextRequest, NextResponse } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";
import { 
  isRunningInKubernetes, 
  deleteInstance as deleteK8sInstance 
} from "@/lib/kubernetes";

const execAsync = promisify(exec);

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { uiUrl, instanceId } = body;

    // Kubernetes mode - use instanceId
    if (isRunningInKubernetes()) {
      if (!instanceId) {
        return NextResponse.json(
          { success: false, error: "Missing instanceId parameter for Kubernetes delete" },
          { status: 400 }
        );
      }

      console.log(`=== Deleting K8s instance ${instanceId} ===`);
      
      const result = await deleteK8sInstance(instanceId);
      
      if (result.success) {
        return NextResponse.json({
          success: true,
          instanceId,
          message: `Instance ${instanceId} deleted from Kubernetes`,
        });
      } else {
        return NextResponse.json(
          { 
            success: false, 
            error: result.error || "Failed to delete instance from Kubernetes" 
          },
          { status: 500 }
        );
      }
    }

    // Docker mode - use uiUrl to extract port
    if (!uiUrl) {
      return NextResponse.json(
        { success: false, error: "Missing uiUrl parameter" },
        { status: 400 }
      );
    }

    // Extract port from uiUrl
    const portMatch = uiUrl.match(/:(\d+)(?:\/|$)/);
    if (!portMatch) {
      return NextResponse.json(
        { success: false, error: `Could not extract port from URL: ${uiUrl}` },
        { status: 400 }
      );
    }

    const port = parseInt(portMatch[1], 10);
    
    // Calculate instance number from port
    // Port 19992 = instance 1, 29992 = instance 2, etc.
    const instanceNum = Math.floor(port / 10000);
    
    if (instanceNum < 1 || instanceNum > 99) {
      return NextResponse.json(
        { success: false, error: `Invalid instance number ${instanceNum} derived from port ${port}` },
        { status: 400 }
      );
    }
    
    // Don't allow deleting instance 1 (the main instance)
    if (instanceNum === 1) {
      return NextResponse.json(
        { success: false, error: "Cannot delete the main instance" },
        { status: 400 }
      );
    }

    console.log(`=== Deleting Docker instance ${instanceNum} ===`);
    console.log(`URL: ${uiUrl}, Port: ${port}`);

    const dockerDir = process.env.NODE_ENV === "production" ? "/bytebot2/docker" : "/Users/yg/bytebot2/docker";
    const composeFile = `docker-compose.instance${instanceNum}.yml`;
    const projectName = `bytebot${instanceNum}`;

    // First, try to use docker compose down with project name (cleanest approach)
    try {
      console.log(`Trying: docker compose -p ${projectName} -f ${composeFile} down -v`);
      const { stdout, stderr } = await execAsync(
        `cd ${dockerDir} && docker compose -p ${projectName} -f ${composeFile} down -v 2>&1`,
        { timeout: 60000 }
      );
      console.log("Docker compose down output:", stdout || stderr);
      
      return NextResponse.json({
        success: true,
        instanceNum,
        message: `Instance ${instanceNum} stopped and removed via docker compose`,
      });
    } catch {
      console.log("Docker compose down failed, trying direct container removal...");
    }

    // Fallback: Direct container removal
    const containers = [
      `bytebot-ui-${instanceNum}`,
      `bytebot-agent-${instanceNum}`,
      `bytebot-desktop-${instanceNum}`,
      `bytebot-postgres-${instanceNum}`,
    ];

    const results: string[] = [];
    let successCount = 0;

    for (const container of containers) {
      try {
        // Check if container exists first
        const { stdout: existsOutput } = await execAsync(
          `docker ps -a --format '{{.Names}}' | grep -w "${container}" || true`
        );
        
        if (existsOutput.trim()) {
          // Container exists, force remove it
          const { stdout } = await execAsync(`docker rm -f ${container} 2>&1`);
          results.push(`${container}: removed`);
          successCount++;
          console.log(`Removed: ${container}`, stdout);
        } else {
          results.push(`${container}: not found`);
          console.log(`Not found: ${container}`);
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        results.push(`${container}: error - ${errorMsg}`);
        console.error(`Error removing ${container}:`, errorMsg);
      }
    }

    // Clean up network
    const networkName = `bytebot${instanceNum}_bytebot-network`;
    try {
      await execAsync(`docker network rm ${networkName} 2>&1 || true`);
      results.push(`network ${networkName}: removed`);
    } catch {
      results.push(`network ${networkName}: skipped or not found`);
    }

    // Clean up volume
    const volumeName = `bytebot${instanceNum}_postgres_data_${instanceNum}`;
    try {
      await execAsync(`docker volume rm ${volumeName} 2>&1 || true`);
      results.push(`volume ${volumeName}: removed`);
    } catch {
      results.push(`volume ${volumeName}: skipped or not found`);
    }

    console.log(`Instance ${instanceNum} deletion results:`, results);

    return NextResponse.json({
      success: successCount > 0,
      instanceNum,
      message: `Instance ${instanceNum}: ${successCount} containers removed`,
      details: results,
    });
  } catch (error) {
    console.error("Failed to delete instance:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to delete instance",
      },
      { status: 500 }
    );
  }
}
