import { NextResponse } from "next/server";

type Instance = {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
};

type ScoreInfo = {
  score: number | null;
  timestamp?: string;
};

type InstanceWithScore = Instance & {
  recaptchaScore: ScoreInfo;
};

export const dynamic = "force-dynamic";

async function fetchScore(inst: Instance): Promise<ScoreInfo> {
  try {
    // Agent runs on port 9991, UI on 9992 - derive agent URL from UI URL
    const agentUrl = inst.uiUrl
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
    
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${agentUrl}/recaptcha/score`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeout);
    
    if (!res.ok) return { score: null };
    const data = await res.json();
    return {
      score: data.score ?? null,
      timestamp: data.timestamp,
    };
  } catch {
    return { score: null };
  }
}

export async function GET() {
  try {
    const raw = process.env.NEXT_PUBLIC_INSTANCES;
    let allInstances: Instance[] = [];

    if (raw) {
      try {
        allInstances = JSON.parse(raw);
      } catch {
        // fall through
      }
    }

    if (!Array.isArray(allInstances) || allInstances.length === 0) {
      allInstances = [
        { name: "Instance 1", uiUrl: "http://localhost:19992", desktopUrl: "http://localhost:19990" },
        { name: "Instance 2", uiUrl: "http://localhost:29992", desktopUrl: "http://localhost:29990" },
      ];
    }

    // Fetch scores for all instances in parallel
    const results: InstanceWithScore[] = await Promise.all(
      allInstances.map(async (inst) => {
        const recaptchaScore = await fetchScore(inst);
        return { ...inst, recaptchaScore };
      })
    );

    return NextResponse.json(results);
  } catch {
    return NextResponse.json([]);
  }
}

