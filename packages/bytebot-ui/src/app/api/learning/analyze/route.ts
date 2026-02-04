import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const AGENT_URL = process.env.AGENT_URL || "http://bytebot-agent:3000";

export async function POST() {
  try {
    const res = await fetch(`${AGENT_URL}/learning/analyze`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(30000), // Longer timeout for analysis
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Failed to run analysis" },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("Learning analysis error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

