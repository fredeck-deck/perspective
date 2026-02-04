import { NextRequest, NextResponse } from "next/server";

type Instance = {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
};

function hasMessage(e: unknown): e is { message: string } {
  if (typeof e !== "object" || e === null) return false;
  const maybe = e as { message?: unknown };
  return typeof maybe.message === "string";
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const description: string = (body?.description || "").toString();
    if (!description.trim()) {
      return NextResponse.json({ error: "Missing description" }, { status: 400 });
    }
    const raw = process.env.NEXT_PUBLIC_WHITELISTED_BROADCAST ?? process.env.NEXT_PUBLIC_INSTANCES;
    const instances: Instance[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(instances) || instances.length === 0) {
      return NextResponse.json({ error: "No instances configured" }, { status: 400 });
    }
    const results = await Promise.all(
      instances.map(async (inst) => {
        try {
          // fetch available models from the instance
          const modelsRes = await fetch(`${inst.uiUrl}/api/tasks/models`, { cache: "no-store" });
          const models = modelsRes.ok ? await modelsRes.json() : [];
          const model = Array.isArray(models) && models.length > 0 ? models[0] : undefined;
          const taskBody = model ? { description, model } : { description };
          const res = await fetch(`${inst.uiUrl}/api/tasks`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(taskBody),
          });
          if (!res.ok) {
            const err = await res.text();
            return { instance: inst.name, ok: false, error: err || res.statusText };
          }
          const data = await res.json();
          return { instance: inst.name, ok: true, taskId: data?.id ?? null };
        } catch (e: unknown) {
          const msg = hasMessage(e) ? e.message : "request_failed";
          return { instance: inst.name, ok: false, error: msg };
        }
      })
    );
    const sent = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok);
    return NextResponse.json({ sent, failed });
  } catch (e: unknown) {
    const msg = hasMessage(e) ? e.message : "unexpected_error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}


