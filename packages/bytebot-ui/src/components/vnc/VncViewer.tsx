"use client";

import React, { useRef, useEffect, useState } from "react";

interface VncViewerProps {
  viewOnly?: boolean;
  desktopTarget?: string; // K8s service name like "perspective-desktop-inst-xxx"
}

export function VncViewer({ viewOnly = true, desktopTarget }: VncViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [VncComponent, setVncComponent] = useState<any>(null);
  const [wsUrl, setWsUrl] = useState<string | null>(null);

  useEffect(() => {
    // Dynamically import the VncScreen component only on the client side
    import("react-vnc").then(({ VncScreen }) => {
      setVncComponent(() => VncScreen);
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return; // SSR safety‑net
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    // Pass target desktop as query parameter if provided
    // Add unique timestamp to prevent WebSocket caching/reuse
    const params = new URLSearchParams();
    if (desktopTarget) {
      params.set("target", desktopTarget);
    }
    params.set("_t", Date.now().toString()); // Cache buster
    setWsUrl(`${proto}://${window.location.host}/api/proxy/websockify?${params.toString()}`);
  }, [desktopTarget]);

  return (
    <div ref={containerRef} className="h-full w-full">
      {VncComponent && wsUrl && (
        <VncComponent
          rfbOptions={{
            secure: false,
            shared: true,
            wsProtocols: ["binary"],
          }}
          // autoConnect={true}
          key={`${viewOnly ? "view-only" : "interactive"}-${desktopTarget || "default"}`}
          url={wsUrl}
          scaleViewport
          viewOnly={viewOnly}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </div>
  );
}
