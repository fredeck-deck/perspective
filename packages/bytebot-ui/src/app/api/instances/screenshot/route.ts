import { NextRequest, NextResponse } from "next/server";
import { isRunningInKubernetes } from "@/lib/kubernetes";

// Cache screenshots for 3 seconds to avoid hammering the desktops
const screenshotCache = new Map<string, { data: string; timestamp: number }>();
const CACHE_TTL = 3000; // 3 seconds

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const target = searchParams.get("target");

  if (!target) {
    return NextResponse.json({ error: "Missing target parameter" }, { status: 400 });
  }

  // Check cache first
  const cached = screenshotCache.get(target);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json({ screenshot: cached.data });
  }

  try {
    let screenshotUrl: string;

    if (isRunningInKubernetes()) {
      // In K8s, target is a service name like "perspective-desktop-inst-xxx"
      screenshotUrl = `http://${target}:9990/api/screenshot`;
    } else {
      // Local Docker mode - target is a port or URL
      const desktopVncUrl = process.env.BYTEBOT_DESKTOP_VNC_URL || "http://localhost:9990";
      screenshotUrl = `${desktopVncUrl.replace(/\/websockify$/, "")}/api/screenshot`;
    }

    // Try to fetch screenshot from the desktop
    // The bytebot-desktop doesn't have a screenshot API, so we'll use a fallback approach
    const response = await fetch(screenshotUrl, {
      method: "GET",
      signal: AbortSignal.timeout(5000), // 5 second timeout
    }).catch(() => null);

    if (response?.ok) {
      const data = await response.json();
      screenshotCache.set(target, { data: data.screenshot, timestamp: Date.now() });
      return NextResponse.json({ screenshot: data.screenshot });
    }

    // Fallback: Return a placeholder indicating no screenshot available
    return NextResponse.json({ 
      screenshot: null, 
      status: "unavailable",
      message: "Screenshot API not available on this desktop" 
    });

  } catch (error) {
    console.error("Error fetching screenshot:", error);
    return NextResponse.json({ 
      screenshot: null, 
      status: "error",
      message: "Failed to capture screenshot" 
    });
  }
}
