"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { VncViewer } from "@/components/vnc/VncViewer";

function EmbeddedDesktopContent() {
  const searchParams = useSearchParams();
  const interactive = searchParams.get("interactive") === "true";
  const target = searchParams.get("target"); // K8s service name for dynamic desktops

  // Full-bleed, headerless desktop for embedding
  // Supports both view-only and interactive modes via ?interactive=true
  // Supports targeting specific desktop via ?target=SERVICE_NAME
  return (
    <div className="h-screen w-screen overflow-hidden bg-black">
      <div className="mx-auto h-full max-w-[1280px]">
        <div className="aspect-[4/3] h-full w-full">
          <VncViewer viewOnly={!interactive} desktopTarget={target || undefined} />
        </div>
      </div>
    </div>
  );
}

export default function EmbeddedDesktop() {
  return (
    <Suspense fallback={<div className="h-screen w-screen bg-black" />}>
      <EmbeddedDesktopContent />
    </Suspense>
  );
}
