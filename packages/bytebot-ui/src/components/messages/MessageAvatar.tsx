import React from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { User03Icon, AiBrainIcon } from "@hugeicons/core-free-icons";
import { Role } from "@/types";

interface MessageAvatarProps {
  role: Role;
}

export function MessageAvatar({ role }: MessageAvatarProps) {
  const baseClasses = "flex flex-shrink-0 items-center justify-center rounded-md border border-bytebot-bronze-light-7 bg-bytebot-bronze-light-1 h-[28px] w-[28px]";

  if (role === Role.ASSISTANT) {
    return (
      <div className={baseClasses}>
        <HugeiconsIcon
          icon={AiBrainIcon}
          className="text-bytebot-bronze-dark-9 w-4 h-4"
        />
      </div>
    );
  }

  return (
    <div className={baseClasses}>
      <HugeiconsIcon
        icon={User03Icon}
        className="text-bytebot-bronze-dark-9 w-4 h-4"
      />
    </div>
  );
}