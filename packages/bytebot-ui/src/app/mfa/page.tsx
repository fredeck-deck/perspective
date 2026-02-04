"use client";

import React, { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Add01Icon,
  SmartPhone01Icon,
  Mail01Icon,
  Key01Icon,
  CheckmarkCircle02Icon,
  AlertCircleIcon,
  Copy01Icon,
} from "hugeicons-react";

interface MFAMethod {
  id: string;
  serviceName: string;
  type: "totp" | "sms" | "email" | "hardware";
  accountIdentifier: string;
  status: "active" | "pending" | "expired";
  lastUsed?: string;
  secret?: string;
}

const mockMFAMethods: MFAMethod[] = [
  {
    id: "1",
    serviceName: "Amazon Seller",
    type: "totp",
    accountIdentifier: "test@test.com",
    status: "active",
    lastUsed: "2 minutes ago",
    secret: "JBSWY3DPEHPK3PXP",
  },
  {
    id: "2",
    serviceName: "Adyen",
    type: "sms",
    accountIdentifier: "+1 (555) 123-4567",
    status: "active",
    lastUsed: "1 hour ago",
  },
  {
    id: "3",
    serviceName: "Stripe",
    type: "totp",
    accountIdentifier: "finance@company.com",
    status: "active",
    lastUsed: "3 hours ago",
    secret: "GEZDGNBVGY3TQOJQ",
  },
  {
    id: "4",
    serviceName: "PayPal",
    type: "email",
    accountIdentifier: "payments@company.com",
    status: "pending",
  },
  {
    id: "5",
    serviceName: "Shopify",
    type: "totp",
    accountIdentifier: "admin@company.com",
    status: "expired",
    secret: "MFRGGZDFMY3TQYLQ",
  },
];

const typeIcons = {
  totp: Key01Icon,
  sms: SmartPhone01Icon,
  email: Mail01Icon,
  hardware: Key01Icon,
};

const typeLabels = {
  totp: "Authenticator App",
  sms: "SMS",
  email: "Email",
  hardware: "Hardware Key",
};

const statusColors = {
  active: "text-green-400",
  pending: "text-yellow-400",
  expired: "text-red-400",
};

const statusBgColors = {
  active: "bg-green-500/10",
  pending: "bg-yellow-500/10",
  expired: "bg-red-500/10",
};

export default function MFAPage() {
  const [methods] = useState<MFAMethod[]>(mockMFAMethods);
  const [selectedMethod, setSelectedMethod] = useState<MFAMethod | null>(mockMFAMethods[0]);
  const [currentOTP, setCurrentOTP] = useState("384 291");
  const [otpTimeLeft, setOtpTimeLeft] = useState(23);

  // Generate a fake countdown timer display
  React.useEffect(() => {
    const interval = setInterval(() => {
      setOtpTimeLeft((prev) => (prev > 0 ? prev - 1 : 30));
      if (otpTimeLeft === 0) {
        // Generate new fake OTP
        const newOtp = `${Math.floor(Math.random() * 1000).toString().padStart(3, "0")} ${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`;
        setCurrentOTP(newOtp);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [otpTimeLeft]);

  const copyOTP = () => {
    navigator.clipboard.writeText(currentOTP.replace(" ", ""));
  };

  return (
    <DashboardLayout
      title="MFA Management"
      subtitle="Manage multi-factor authentication for your services"
      headerRight={
        <Button className="gradient-btn text-white border-0">
          <Add01Icon className="mr-2 h-4 w-4 relative z-10" />
          <span className="relative z-10">Add MFA Method</span>
        </Button>
      }
    >
      <div className="grid grid-cols-12 gap-6">
        {/* MFA Methods List */}
        <div className="col-span-5">
          <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2">
            <div className="border-b border-white/10 px-4 py-3">
              <h3 className="text-sm font-medium text-white">
                Configured Methods ({methods.length})
              </h3>
            </div>
            <div className="divide-y divide-white/5">
              {methods.map((method) => {
                const Icon = typeIcons[method.type];
                return (
                  <button
                    key={method.id}
                    onClick={() => setSelectedMethod(method)}
                    className={`flex w-full items-center gap-4 px-4 py-3 text-left transition-colors ${
                      selectedMethod?.id === method.id
                        ? "bg-white/5"
                        : "hover:bg-white/5"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-lg ${statusBgColors[method.status]}`}
                    >
                      <Icon className={`h-5 w-5 ${statusColors[method.status]}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium text-white">
                        {method.serviceName}
                      </p>
                      <p className="truncate text-xs text-bytebot-bronze-dark-11">
                        {method.accountIdentifier}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 text-xs ${statusColors[method.status]}`}
                      >
                        {method.status === "active" && (
                          <CheckmarkCircle02Icon className="h-3 w-3" />
                        )}
                        {method.status === "expired" && (
                          <AlertCircleIcon className="h-3 w-3" />
                        )}
                        {method.status.charAt(0).toUpperCase() + method.status.slice(1)}
                      </span>
                      {method.lastUsed && (
                        <p className="mt-0.5 text-xs text-bytebot-bronze-dark-11">
                          {method.lastUsed}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Selected Method Details */}
        <div className="col-span-7">
          {selectedMethod ? (
            <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
              <div className="mb-6 flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-medium text-white">
                    {selectedMethod.serviceName}
                  </h2>
                  <p className="mt-1 text-sm text-bytebot-bronze-dark-11">
                    {typeLabels[selectedMethod.type]} • {selectedMethod.accountIdentifier}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-medium ${statusBgColors[selectedMethod.status]} ${statusColors[selectedMethod.status]}`}
                >
                  {selectedMethod.status.charAt(0).toUpperCase() + selectedMethod.status.slice(1)}
                </span>
              </div>

              {/* TOTP Display */}
              {selectedMethod.type === "totp" && selectedMethod.status === "active" && (
                <div className="mb-6">
                  <label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                    Current Code
                  </label>
                  <div className="flex items-center gap-4 rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 p-4">
                    <span className="font-mono text-4xl tracking-[0.3em] text-white">
                      {currentOTP}
                    </span>
                    <button
                      onClick={copyOTP}
                      className="rounded-lg p-2 text-bytebot-bronze-dark-11 hover:bg-white/10 hover:text-white"
                    >
                      <Copy01Icon className="h-5 w-5" />
                    </button>
                    <div className="ml-auto flex flex-col items-end">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="gradient-highlight h-full transition-all duration-1000 rounded-full"
                          style={{ width: `${(otpTimeLeft / 30) * 100}%` }}
                        />
                      </div>
                      <span className="mt-1 text-xs text-bytebot-bronze-dark-11">
                        {otpTimeLeft}s remaining
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Secret Key (for backup) */}
              {selectedMethod.secret && (
                <div className="mb-6">
                  <label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                    Secret Key (Backup)
                  </label>
                  <Input
                    value={selectedMethod.secret}
                    readOnly
                    className="border-white/10 bg-bytebot-bronze-dark-1 font-mono text-white"
                  />
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-3">
                <Button className="gradient-btn text-white border-0">
                  <span className="relative z-10">Use This Code</span>
                </Button>
                <Button
                  variant="outline"
                  className="border-white/10 text-white hover:bg-white/5"
                >
                  Edit
                </Button>
                <Button
                  variant="outline"
                  className="border-red-500/30 text-red-400 hover:bg-red-500/10"
                >
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl border border-white/10 bg-bytebot-bronze-dark-2">
              <p className="text-bytebot-bronze-dark-11">
                Select an MFA method to view details
              </p>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
