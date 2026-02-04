import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

// Default browsing sequence
const DEFAULT_SEQUENCE = `Open Firefox and perform the following browsing sequence:
1. Navigate to google.com and search for "weather today"
2. Click on the first result
3. Wait 5 seconds
4. Navigate to youtube.com
5. Search for "relaxing music"
6. Click on the first video result
7. Wait 10 seconds
8. Navigate to https://antcpt.com/score_detector/ and report the reCAPTCHA score`;

// Convert UI URL to agent URL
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

export async function GET() {
  // Return the current browsing sequence
  const cookieStore = await cookies();
  const sequence = cookieStore.get("browsing-sequence")?.value || DEFAULT_SEQUENCE;
  return NextResponse.json({ sequence });
}

export async function PUT(req: NextRequest) {
  // Update the browsing sequence
  const { sequence } = await req.json();
  
  const response = NextResponse.json({ success: true });
  response.cookies.set("browsing-sequence", sequence, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365, // 1 year
  });
  
  return response;
}

export async function POST(req: NextRequest) {
  try {
    const { uiUrl } = await req.json();
    
    if (!uiUrl) {
      return NextResponse.json({ error: "uiUrl is required" }, { status: 400 });
    }

    const agentUrl = getAgentUrl(uiUrl);

    // Get the browsing sequence
    const cookieStore = await cookies();
    const sequence = cookieStore.get("browsing-sequence")?.value || DEFAULT_SEQUENCE;

    // Step 1: Cancel any running task
    try {
      const tasksRes = await fetch(`${agentUrl}/tasks?limit=1`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      
      if (tasksRes.ok) {
        const tasksData = await tasksRes.json();
        if (tasksData.tasks && tasksData.tasks.length > 0) {
          const currentTask = tasksData.tasks[0];
          if (currentTask.status === "RUNNING" || currentTask.status === "PENDING") {
            await fetch(`${agentUrl}/tasks/${currentTask.id}/cancel`, {
              method: "POST",
              signal: AbortSignal.timeout(5000),
            });
          }
        }
      }
    } catch (e) {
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

    // Step 3: Create the browsing sequence task
    const createRes = await fetch(`${agentUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: sequence,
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
    console.error("Browsing sequence error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

