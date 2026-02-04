"use client";

import React, { useState, useEffect, useCallback } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Add01Icon,
  AlertCircleIcon,
  ViewIcon,
  ViewOffIcon,
  Link01Icon,
  Delete02Icon,
  Loading03Icon,
  Copy01Icon,
  CheckmarkCircle02Icon,
} from "hugeicons-react";

interface Credential {
  id: string;
  name: string;
  username: string;
  password: string;
  otpSecret?: string | null;
  website?: string | null;
  notes?: string | null;
  lastUsed?: string | null;
  expiresAt?: string | null;
  isActive: boolean;
  serviceId: string;
}

interface Service {
  id: string;
  name: string;
  icon?: string | null;
  website?: string | null;
  notes?: string | null;
  needsAttention: boolean;
  credentials: Credential[];
}

interface OTPResponse {
  code: string;
  remaining: number;
}

export default function VaultPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedCredential, setSelectedCredential] = useState<Credential | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [otpData, setOtpData] = useState<OTPResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Modal states
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [showCredentialModal, setShowCredentialModal] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [editingCredential, setEditingCredential] = useState<Credential | null>(null);

  // Form states
  const [serviceForm, setServiceForm] = useState({ name: "", website: "", notes: "" });
  const [credentialForm, setCredentialForm] = useState({
    name: "",
    username: "",
    password: "",
    otpSecret: "",
    website: "",
    notes: "",
  });

  // Fetch services
  const fetchServices = useCallback(async () => {
    try {
      const response = await fetch("/api/vault/services");
      if (response.ok) {
        const data = await response.json();
        setServices(data);
        // Restore selection if possible
        if (selectedService) {
          const updated = data.find((s: Service) => s.id === selectedService.id);
          if (updated) {
            setSelectedService(updated);
            if (selectedCredential) {
              const updatedCred = updated.credentials.find(
                (c: Credential) => c.id === selectedCredential.id
              );
              setSelectedCredential(updatedCred || updated.credentials[0] || null);
            }
          }
        }
      }
    } catch (error) {
      console.error("Failed to fetch services:", error);
    } finally {
      setLoading(false);
    }
  }, [selectedService, selectedCredential]);

  useEffect(() => {
    fetchServices();
  }, []);

  // OTP refresh interval
  useEffect(() => {
    if (!selectedCredential?.otpSecret) {
      setOtpData(null);
      return;
    }

    const fetchOTP = async () => {
      try {
        const response = await fetch(`/api/vault/credentials/${selectedCredential.id}/otp`);
        if (response.ok) {
          const data = await response.json();
          setOtpData(data);
        }
      } catch (error) {
        console.error("Failed to fetch OTP:", error);
      }
    };

    fetchOTP();
    const interval = setInterval(fetchOTP, 1000);
    return () => clearInterval(interval);
  }, [selectedCredential]);

  const attentionCount = services.filter((s) => s.needsAttention).length;

  // Group services alphabetically
  const groupedServices = services.reduce((acc, service) => {
    const letter = service.name[0]?.toUpperCase() || "#";
    if (!acc[letter]) acc[letter] = [];
    acc[letter].push(service);
    return acc;
  }, {} as Record<string, Service[]>);

  const handleSelectService = (service: Service) => {
    setSelectedService(service);
    setSelectedCredential(service.credentials[0] || null);
    setShowPassword(false);
  };

  const handleCopy = async (text: string, field: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(field);
    setTimeout(() => setCopied(null), 2000);
  };

  // Service CRUD
  const handleSaveService = async () => {
    try {
      const url = editingService
        ? `/api/vault/services/${editingService.id}`
        : "/api/vault/services";
      const method = editingService ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(serviceForm),
      });

      if (response.ok) {
        await fetchServices();
        setShowServiceModal(false);
        setEditingService(null);
        setServiceForm({ name: "", website: "", notes: "" });
      }
    } catch (error) {
      console.error("Failed to save service:", error);
    }
  };

  const handleDeleteService = async (id: string) => {
    if (!confirm("Delete this service and all its credentials?")) return;
    try {
      await fetch(`/api/vault/services/${id}`, { method: "DELETE" });
      await fetchServices();
      if (selectedService?.id === id) {
        setSelectedService(null);
        setSelectedCredential(null);
      }
    } catch (error) {
      console.error("Failed to delete service:", error);
    }
  };

  // Credential CRUD
  const handleSaveCredential = async () => {
    if (!selectedService && !editingCredential) return;

    try {
      const url = editingCredential
        ? `/api/vault/credentials/${editingCredential.id}`
        : "/api/vault/credentials";
      const method = editingCredential ? "PUT" : "POST";

      const body = editingCredential
        ? credentialForm
        : { ...credentialForm, serviceId: selectedService!.id };

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        await fetchServices();
        setShowCredentialModal(false);
        setEditingCredential(null);
        setCredentialForm({
          name: "",
          username: "",
          password: "",
          otpSecret: "",
          website: "",
          notes: "",
        });
      }
    } catch (error) {
      console.error("Failed to save credential:", error);
    }
  };

  const handleDeleteCredential = async (id: string) => {
    if (!confirm("Delete this credential?")) return;
    try {
      await fetch(`/api/vault/credentials/${id}`, { method: "DELETE" });
      await fetchServices();
      if (selectedCredential?.id === id) {
        setSelectedCredential(selectedService?.credentials[0] || null);
      }
    } catch (error) {
      console.error("Failed to delete credential:", error);
    }
  };

  const openEditService = (service: Service) => {
    setEditingService(service);
    setServiceForm({
      name: service.name,
      website: service.website || "",
      notes: service.notes || "",
    });
    setShowServiceModal(true);
  };

  const openEditCredential = (credential: Credential) => {
    setEditingCredential(credential);
    setCredentialForm({
      name: credential.name,
      username: credential.username,
      password: credential.password,
      otpSecret: credential.otpSecret || "",
      website: credential.website || "",
      notes: credential.notes || "",
    });
    setShowCredentialModal(true);
  };

  const openNewService = () => {
    setEditingService(null);
    setServiceForm({ name: "", website: "", notes: "" });
    setShowServiceModal(true);
  };

  const openNewCredential = () => {
    setEditingCredential(null);
    setCredentialForm({
      name: `Set ${(selectedService?.credentials.length || 0) + 1}`,
      username: "",
      password: "",
      otpSecret: "",
      website: selectedService?.website || "",
      notes: "",
    });
    setShowCredentialModal(true);
  };

  if (loading) {
    return (
      <DashboardLayout title="Vault" subtitle="Manage credentials for your autonomous workflows">
        <div className="flex h-[400px] items-center justify-center">
          <Loading03Icon className="h-8 w-8 animate-spin text-amber-500" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Vault"
      subtitle="Manage credentials for your autonomous workflows"
      headerRight={
        <Button className="gradient-btn text-white border-0" onClick={openNewService}>
          <Add01Icon className="mr-2 h-4 w-4 relative z-10" />
          <span className="relative z-10">New Service</span>
        </Button>
      }
    >
      {/* Attention Banner */}
      {attentionCount > 0 && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-yellow-500/20 bg-yellow-500/10 px-4 py-3">
          <AlertCircleIcon className="h-5 w-5 text-yellow-500" />
          <span className="text-sm text-yellow-200">
            {attentionCount} service{attentionCount > 1 ? "s" : ""} need your attention
          </span>
        </div>
      )}

      {/* Three Column Layout */}
      <div className="grid h-[calc(100vh-20rem)] grid-cols-12 gap-6 overflow-hidden rounded-xl border border-white/10 bg-bytebot-bronze-dark-2">
        {/* Column 1: Services List */}
        <div className="col-span-3 overflow-y-auto border-r border-white/10">
          <div className="p-4">
            <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
              Services
            </h3>
            {services.length === 0 ? (
              <p className="text-sm text-bytebot-bronze-dark-11">
                No services yet. Click &quot;New Service&quot; to add one.
              </p>
            ) : (
              Object.entries(groupedServices)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([letter, letterServices]) => (
                  <div key={letter} className="mb-4">
                    <div className="mb-2 text-xs font-semibold text-bytebot-bronze-dark-11">
                      {letter}
                    </div>
                    {letterServices.map((service) => (
                      <button
                        key={service.id}
                        onClick={() => handleSelectService(service)}
                        className={`relative mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors overflow-hidden ${
                          selectedService?.id === service.id
                            ? "gradient-highlight text-white"
                            : "text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <span className="relative z-10">{service.name}</span>
                        {service.needsAttention && (
                          <span className="relative z-10 h-2 w-2 rounded-full bg-yellow-500" />
                        )}
                      </button>
                    ))}
                  </div>
                ))
            )}
          </div>
        </div>

        {/* Column 2: Credential Sets */}
        <div className="col-span-3 overflow-y-auto border-r border-white/10">
          <div className="p-4">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-bytebot-bronze-dark-11">
                Credentials
              </h3>
              {selectedService && (
                <button
                  onClick={() => openEditService(selectedService)}
                  className="text-xs text-bytebot-bronze-dark-11 hover:text-white"
                >
                  Edit Service
                </button>
              )}
            </div>
            {selectedService?.credentials.map((cred) => (
              <button
                key={cred.id}
                onClick={() => {
                  setSelectedCredential(cred);
                  setShowPassword(false);
                }}
                className={`mb-2 flex w-full items-center rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                  selectedCredential?.id === cred.id
                    ? "bg-white/10 text-white"
                    : "text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
                }`}
              >
                {cred.name}
              </button>
            ))}
            {selectedService && (
              <button
                onClick={openNewCredential}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 px-3 py-2.5 text-sm text-bytebot-bronze-dark-11 transition-colors hover:border-amber-500 hover:text-white"
              >
                <Add01Icon className="h-4 w-4" />
                Add Credential
              </button>
            )}
          </div>
        </div>

        {/* Column 3: Credential Details */}
        <div className="col-span-6 overflow-y-auto">
          <div className="p-6">
            {selectedCredential && selectedService ? (
              <>
                <div className="mb-6 flex items-center justify-between">
                  <h2 className="text-xl font-medium text-white">{selectedService.name}</h2>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-white/10 text-white hover:bg-white/5"
                      onClick={() => openEditCredential(selectedCredential)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-red-500/20 text-red-400 hover:bg-red-500/10"
                      onClick={() => handleDeleteCredential(selectedCredential.id)}
                    >
                      <Delete02Icon className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-5">
                  {/* Username */}
                  <div>
                    <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                      Username
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        value={selectedCredential.username}
                        readOnly
                        className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                      />
                      <button
                        onClick={() => handleCopy(selectedCredential.username, "username")}
                        className="rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 p-2.5 text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
                      >
                        {copied === "username" ? (
                          <CheckmarkCircle02Icon className="h-4 w-4 text-green-500" />
                        ) : (
                          <Copy01Icon className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                      Password
                    </Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input
                          type={showPassword ? "text" : "password"}
                          value={selectedCredential.password}
                          readOnly
                          className="border-white/10 bg-bytebot-bronze-dark-1 pr-10 text-white"
                        />
                        <button
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-bytebot-bronze-dark-11 hover:text-white"
                        >
                          {showPassword ? (
                            <ViewOffIcon className="h-4 w-4" />
                          ) : (
                            <ViewIcon className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <button
                        onClick={() => handleCopy(selectedCredential.password, "password")}
                        className="rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 p-2.5 text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
                      >
                        {copied === "password" ? (
                          <CheckmarkCircle02Icon className="h-4 w-4 text-green-500" />
                        ) : (
                          <Copy01Icon className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* OTP */}
                  {selectedCredential.otpSecret && otpData && (
                    <div>
                      <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                        One-Time Password
                      </Label>
                      <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 px-4 py-3">
                        <span className="font-mono text-2xl tracking-widest text-white">
                          {otpData.code.slice(0, 3)} {otpData.code.slice(3)}
                        </span>
                        <div className="ml-auto flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full gradient-highlight rounded-full transition-all duration-1000"
                              style={{ width: `${(otpData.remaining / 30) * 100}%` }}
                            />
                          </div>
                          <span className="text-xs text-bytebot-bronze-dark-11 w-6">
                            {otpData.remaining}s
                          </span>
                        </div>
                        <button
                          onClick={() => handleCopy(otpData.code, "otp")}
                          className="text-bytebot-bronze-dark-11 hover:text-white"
                        >
                          {copied === "otp" ? (
                            <CheckmarkCircle02Icon className="h-4 w-4 text-green-500" />
                          ) : (
                            <Copy01Icon className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Website */}
                  {(selectedCredential.website || selectedService.website) && (
                    <div>
                      <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                        Website
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          value={selectedCredential.website || selectedService.website || ""}
                          readOnly
                          className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                        />
                        <a
                          href={selectedCredential.website || selectedService.website || ""}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 p-2.5 text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
                        >
                          <Link01Icon className="h-4 w-4" />
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  {selectedCredential.notes && (
                    <div>
                      <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                        Notes
                      </Label>
                      <p className="text-sm text-bytebot-bronze-dark-11">
                        {selectedCredential.notes}
                      </p>
                    </div>
                  )}

                  {/* Last Used */}
                  {selectedCredential.lastUsed && (
                    <div className="pt-2 text-xs text-bytebot-bronze-dark-11">
                      Last used: {new Date(selectedCredential.lastUsed).toLocaleString()}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-full items-center justify-center">
                <p className="text-bytebot-bronze-dark-11">
                  {services.length === 0
                    ? "Add a service to get started"
                    : "Select a service and credential"}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Service Modal */}
      {showServiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
            <h3 className="mb-4 text-lg font-medium text-white">
              {editingService ? "Edit Service" : "New Service"}
            </h3>
            <div className="space-y-4">
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Name *
                </Label>
                <Input
                  value={serviceForm.name}
                  onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
                  placeholder="e.g., Amazon Seller"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Website
                </Label>
                <Input
                  value={serviceForm.website}
                  onChange={(e) => setServiceForm({ ...serviceForm, website: e.target.value })}
                  placeholder="https://example.com"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Notes
                </Label>
                <Input
                  value={serviceForm.notes}
                  onChange={(e) => setServiceForm({ ...serviceForm, notes: e.target.value })}
                  placeholder="Optional notes"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-between">
              {editingService && (
                <Button
                  variant="outline"
                  className="border-red-500/20 text-red-400 hover:bg-red-500/10"
                  onClick={() => {
                    handleDeleteService(editingService.id);
                    setShowServiceModal(false);
                  }}
                >
                  Delete
                </Button>
              )}
              <div className="ml-auto flex gap-3">
                <Button
                  variant="outline"
                  className="border-white/10 text-white hover:bg-white/5"
                  onClick={() => setShowServiceModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="gradient-btn text-white border-0"
                  onClick={handleSaveService}
                  disabled={!serviceForm.name}
                >
                  <span className="relative z-10">Save</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Credential Modal */}
      {showCredentialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
            <h3 className="mb-4 text-lg font-medium text-white">
              {editingCredential ? "Edit Credential" : "New Credential"}
            </h3>
            <div className="space-y-4">
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Name *
                </Label>
                <Input
                  value={credentialForm.name}
                  onChange={(e) => setCredentialForm({ ...credentialForm, name: e.target.value })}
                  placeholder="e.g., Production, Set 1"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Username *
                </Label>
                <Input
                  value={credentialForm.username}
                  onChange={(e) =>
                    setCredentialForm({ ...credentialForm, username: e.target.value })
                  }
                  placeholder="user@example.com"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Password *
                </Label>
                <Input
                  type="password"
                  value={credentialForm.password}
                  onChange={(e) =>
                    setCredentialForm({ ...credentialForm, password: e.target.value })
                  }
                  placeholder="••••••••"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  OTP Secret (TOTP)
                </Label>
                <Input
                  value={credentialForm.otpSecret}
                  onChange={(e) =>
                    setCredentialForm({ ...credentialForm, otpSecret: e.target.value })
                  }
                  placeholder="Base32 secret (e.g., JBSWY3DPEHPK3PXP)"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Website Override
                </Label>
                <Input
                  value={credentialForm.website}
                  onChange={(e) =>
                    setCredentialForm({ ...credentialForm, website: e.target.value })
                  }
                  placeholder="https://example.com"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-wider text-bytebot-bronze-dark-11">
                  Notes
                </Label>
                <Input
                  value={credentialForm.notes}
                  onChange={(e) => setCredentialForm({ ...credentialForm, notes: e.target.value })}
                  placeholder="Optional notes"
                  className="border-white/10 bg-bytebot-bronze-dark-1 text-white"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                className="border-white/10 text-white hover:bg-white/5"
                onClick={() => setShowCredentialModal(false)}
              >
                Cancel
              </Button>
              <Button
                className="gradient-btn text-white border-0"
                onClick={handleSaveCredential}
                disabled={!credentialForm.name || !credentialForm.username || !credentialForm.password}
              >
                <span className="relative z-10">Save</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
