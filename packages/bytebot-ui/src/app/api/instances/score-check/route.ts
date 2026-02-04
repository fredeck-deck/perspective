import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Convert UI URL to agent URL (UI is on port X9992, agent is on X9991)
function getAgentUrl(uiUrl: string): string {
  return uiUrl
    .replace("localhost", "host.docker.internal")
    .replace(":19992", ":19991")
    .replace(":29992", ":29991")
    .replace(":39992", ":39991")
    .replace(":49992", ":49991")
    .replace(":59992", ":59991")
    .replace(":60992", ":60991")
    .replace(":61992", ":61991")
    .replace(":62992", ":62991")
    .replace(":63992", ":63991");
}

export async function POST(req: NextRequest) {
  try {
    const { uiUrl } = await req.json();
    
    if (!uiUrl) {
      return NextResponse.json({ error: "uiUrl is required" }, { status: 400 });
    }

    const agentUrl = getAgentUrl(uiUrl);

    // Step 1: Cancel any running task
    try {
      // Get current tasks to find any running ones
      const tasksRes = await fetch(`${agentUrl}/tasks?limit=1`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      
      if (tasksRes.ok) {
        const tasksData = await tasksRes.json();
        if (tasksData.tasks && tasksData.tasks.length > 0) {
          const currentTask = tasksData.tasks[0];
          if (currentTask.status === "RUNNING" || currentTask.status === "PENDING") {
            // Cancel the running task
            await fetch(`${agentUrl}/tasks/${currentTask.id}/cancel`, {
              method: "POST",
              signal: AbortSignal.timeout(5000),
            });
          }
        }
      }
    } catch (e) {
      // Continue even if cancel fails
      console.error("Error cancelling task:", e);
    }

    // Step 2: Get available models
    const modelsRes = await fetch(`${agentUrl}/tasks/models`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    
    if (!modelsRes.ok) {
      return NextResponse.json({ error: "Failed to fetch models" }, { status: 500 });
    }
    
    const models = await modelsRes.json();
    if (!models || models.length === 0) {
      return NextResponse.json({ error: "No models available" }, { status: 500 });
    }

    // Prefer flash model for speed
    const model = models.find((m: { name: string }) => m.name.includes("flash")) || models[0];

    // Step 3: Create the score check task
    const taskDescription = "1. Open Firefox 2. CTRL+L 3. Navigate to https://2captcha.com/demo/recaptcha-v3-enterprise 4. Click the blue button 'Check' at coordinate 437, 499 5. Wait 2000ms";
    
    const createRes = await fetch(`${agentUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: taskDescription,
        model: model,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!createRes.ok) {
      const errorText = await createRes.text();
      return NextResponse.json({ error: `Failed to create task: ${errorText}` }, { status: 500 });
    }

    const task = await createRes.json();
    return NextResponse.json({ success: true, taskId: task.id });
  } catch (error) {
    console.error("Score check error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

