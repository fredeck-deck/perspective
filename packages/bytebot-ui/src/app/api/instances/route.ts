import { NextResponse } from "next/server";

type Instance = {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
  notes?: string;
};

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const raw = process.env.NEXT_PUBLIC_INSTANCES;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return NextResponse.json(parsed as Instance[]);
      }
    }
  } catch {
    // fall through to defaults
  }
  const fallback: Instance[] = [
    { name: "Instance 1", uiUrl: "http://localhost:19992", desktopUrl: "http://localhost:19990" },
    { name: "Instance 2", uiUrl: "http://localhost:29992", desktopUrl: "http://localhost:29990" },
  ];
  return NextResponse.json(fallback);
}


