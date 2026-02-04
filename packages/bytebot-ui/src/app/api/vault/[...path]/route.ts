import { NextRequest, NextResponse } from "next/server";

const AGENT_BASE_URL =
  process.env.BYTEBOT_AGENT_BASE_URL || "http://perspective-agent:9991";

async function proxyToAgent(
  request: NextRequest,
  path: string,
  method: string
) {
  const url = `${AGENT_BASE_URL}/vault/${path}`;

  const headers: HeadersInit = {
    "Content-Type": "application/json",
  };

  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    try {
      body = await request.text();
    } catch {
      // No body
    }
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body || undefined,
    });

    // Handle no content response
    if (response.status === 204) {
      return new NextResponse(null, { status: 204 });
    }

    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error(`Vault API error (${method} ${url}):`, error);
    return NextResponse.json(
      { error: "Failed to connect to agent service" },
      { status: 502 }
    );
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path.join("/"), "GET");
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path.join("/"), "POST");
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path.join("/"), "PUT");
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  return proxyToAgent(request, path.join("/"), "DELETE");
}
