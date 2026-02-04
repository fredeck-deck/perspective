"use client";

import React, { useState, useEffect } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FloppyDiskIcon, CheckmarkCircle02Icon } from "hugeicons-react";

const STORAGE_KEY = "perspective_configuration";

interface Configuration {
  // AI Model Settings
  primaryModel: string;
  supervisorModel: string;
  peerReviewModel: string;
  
  // Execution Settings
  continuousExecution: boolean;
  autoRetryOnFailure: boolean;
  supervisorApproval: boolean;
  peerReview: boolean;
  
  // API Keys
  anthropicApiKey: string;
  openaiApiKey: string;
  googleApiKey: string;
  
  // Instance Settings
  maxConcurrentWorkflows: number;
  taskTimeout: number;
  screenshotInterval: number;
}

const defaultConfig: Configuration = {
  primaryModel: "claude-3.5-sonnet",
  supervisorModel: "claude-3.5-sonnet",
  peerReviewModel: "claude-3-haiku",
  continuousExecution: true,
  autoRetryOnFailure: true,
  supervisorApproval: true,
  peerReview: false,
  anthropicApiKey: "",
  openaiApiKey: "",
  googleApiKey: "",
  maxConcurrentWorkflows: 9,
  taskTimeout: 300,
  screenshotInterval: 1000,
};

function loadConfig(): Configuration {
  if (typeof window === "undefined") return defaultConfig;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return { ...defaultConfig, ...JSON.parse(stored) };
    }
  } catch {
    // ignore
  }
  return defaultConfig;
}

function saveConfig(config: Configuration): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export default function ConfigurationPage() {
  const [config, setConfig] = useState<Configuration>(defaultConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Load config on mount
  useEffect(() => {
    setConfig(loadConfig());
    setMounted(true);
  }, []);

  const handleSave = async () => {
    setIsSaving(true);
    
    // Save to localStorage
    saveConfig(config);
    
    // Also try to update environment variables on running instances
    try {
      const instancesRes = await fetch("/api/instances/health", { cache: "no-store" });
      if (instancesRes.ok) {
        const instances = await instancesRes.json();
        
        // For each running instance, try to update its config
        // This would require a config endpoint on the agent - for now we just save locally
        console.log("Configuration saved. Active instances:", instances.length);
      }
    } catch (error) {
      console.error("Error syncing config:", error);
    }
    
    setIsSaving(false);
    setShowSaved(true);
    setTimeout(() => setShowSaved(false), 2000);
  };

  const updateConfig = <K extends keyof Configuration>(key: K, value: Configuration[K]) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  if (!mounted) {
    return (
      <DashboardLayout title="Configuration" subtitle="Configure global settings for your AI agents">
        <div className="flex items-center justify-center py-20">
          <div className="text-white/60">Loading configuration...</div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Configuration"
      subtitle="Configure global settings for your AI agents"
      headerRight={
        <Button 
          onClick={handleSave}
          disabled={isSaving}
          className="gradient-btn text-white border-0"
        >
          {showSaved ? (
            <>
              <CheckmarkCircle02Icon className="mr-2 h-4 w-4 relative z-10" />
              <span className="relative z-10">Saved!</span>
            </>
          ) : (
            <>
              <FloppyDiskIcon className="mr-2 h-4 w-4 relative z-10" />
              <span className="relative z-10">{isSaving ? "Saving..." : "Save Changes"}</span>
            </>
          )}
        </Button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        {/* AI Model Settings */}
        <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
          <h3 className="mb-6 text-lg font-medium text-white">AI Model Settings</h3>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Primary Model
              </Label>
              <select 
                value={config.primaryModel}
                onChange={(e) => updateConfig("primaryModel", e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 px-4 py-2.5 text-white focus:border-amber-500 focus:outline-none"
              >
                <option value="claude-3.5-sonnet">Claude 3.5 Sonnet</option>
                <option value="claude-3-opus">Claude 3 Opus</option>
                <option value="claude-3-haiku">Claude 3 Haiku</option>
                <option value="gpt-4-turbo">GPT-4 Turbo</option>
                <option value="gpt-4o">GPT-4o</option>
                <option value="gemini-pro">Gemini Pro</option>
              </select>
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Supervisor Model
              </Label>
              <select 
                value={config.supervisorModel}
                onChange={(e) => updateConfig("supervisorModel", e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 px-4 py-2.5 text-white focus:border-amber-500 focus:outline-none"
              >
                <option value="claude-3.5-sonnet">Claude 3.5 Sonnet</option>
                <option value="claude-3-opus">Claude 3 Opus</option>
                <option value="gpt-4-turbo">GPT-4 Turbo</option>
                <option value="gpt-4o">GPT-4o</option>
              </select>
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Peer Review Model
              </Label>
              <select 
                value={config.peerReviewModel}
                onChange={(e) => updateConfig("peerReviewModel", e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-bytebot-bronze-dark-1 px-4 py-2.5 text-white focus:border-amber-500 focus:outline-none"
              >
                <option value="claude-3-haiku">Claude 3 Haiku</option>
                <option value="claude-3.5-sonnet">Claude 3.5 Sonnet</option>
                <option value="gpt-4-turbo">GPT-4 Turbo</option>
              </select>
            </div>
          </div>
        </div>

        {/* Execution Settings */}
        <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
          <h3 className="mb-6 text-lg font-medium text-white">Execution Settings</h3>

          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Continuous Execution</p>
                <p className="text-sm text-bytebot-bronze-dark-11">
                  Run workflows continuously without manual triggers
                </p>
              </div>
              <Switch 
                checked={config.continuousExecution}
                onCheckedChange={(checked) => updateConfig("continuousExecution", checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Auto-Retry on Failure</p>
                <p className="text-sm text-bytebot-bronze-dark-11">
                  Automatically retry failed tasks up to 3 times
                </p>
              </div>
              <Switch 
                checked={config.autoRetryOnFailure}
                onCheckedChange={(checked) => updateConfig("autoRetryOnFailure", checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Supervisor Approval</p>
                <p className="text-sm text-bytebot-bronze-dark-11">
                  Require supervisor approval for critical actions
                </p>
              </div>
              <Switch 
                checked={config.supervisorApproval}
                onCheckedChange={(checked) => updateConfig("supervisorApproval", checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Peer Review</p>
                <p className="text-sm text-bytebot-bronze-dark-11">
                  Enable peer review for high-risk operations
                </p>
              </div>
              <Switch 
                checked={config.peerReview}
                onCheckedChange={(checked) => updateConfig("peerReview", checked)}
              />
            </div>
          </div>
        </div>

        {/* API Keys */}
        <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
          <h3 className="mb-6 text-lg font-medium text-white">API Keys</h3>
          <p className="mb-4 text-sm text-bytebot-bronze-dark-11">
            API keys are stored locally in your browser. For production, set these as environment variables.
          </p>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Anthropic API Key
              </Label>
              <Input
                type="password"
                placeholder="sk-ant-..."
                value={config.anthropicApiKey}
                onChange={(e) => updateConfig("anthropicApiKey", e.target.value)}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                OpenAI API Key
              </Label>
              <Input
                type="password"
                placeholder="sk-..."
                value={config.openaiApiKey}
                onChange={(e) => updateConfig("openaiApiKey", e.target.value)}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Google AI API Key
              </Label>
              <Input
                type="password"
                placeholder="AIza..."
                value={config.googleApiKey}
                onChange={(e) => updateConfig("googleApiKey", e.target.value)}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>
          </div>
        </div>

        {/* Instance Settings */}
        <div className="rounded-xl border border-white/10 bg-bytebot-bronze-dark-2 p-6">
          <h3 className="mb-6 text-lg font-medium text-white">Instance Settings</h3>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Max Concurrent Workflows
              </Label>
              <Input
                type="number"
                value={config.maxConcurrentWorkflows}
                onChange={(e) => updateConfig("maxConcurrentWorkflows", parseInt(e.target.value) || 1)}
                min={1}
                max={20}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Task Timeout (seconds)
              </Label>
              <Input
                type="number"
                value={config.taskTimeout}
                onChange={(e) => updateConfig("taskTimeout", parseInt(e.target.value) || 30)}
                min={30}
                max={3600}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>

            <div>
              <Label className="mb-2 block text-sm text-bytebot-bronze-dark-11">
                Screenshot Interval (ms)
              </Label>
              <Input
                type="number"
                value={config.screenshotInterval}
                onChange={(e) => updateConfig("screenshotInterval", parseInt(e.target.value) || 500)}
                min={500}
                max={5000}
                className="border-white/10 bg-bytebot-bronze-dark-1 text-white focus:border-amber-500"
              />
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
