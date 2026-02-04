"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Button } from "@/components/ui/button";
import {
  PlayIcon,
  PauseIcon,
  ArrowLeft01Icon,
  SentIcon,
  Add01Icon,
  LockPasswordIcon,
  Settings02Icon,
  Cancel01Icon,
  Message01Icon,
  ComputerIcon,
  WavingHand01Icon,
  Loading03Icon,
  Menu01Icon,
} from "hugeicons-react";
import Link from "next/link";
// Configuration utility removed - now using models from agent API

// Types
interface Message {
  id: string;
  role: "user" | "agent";
  content: string;
  timestamp: Date;
}

interface VaultItem {
  id: string;
  name: string;
  type: string;
  icon?: string;
}

interface LogEntry {
  id: string;
  action: string;
  timestamp: Date;
  status: "success" | "pending" | "error";
}

interface AgentData {
  id: string;
  name: string;
  description: string;
  status: "running" | "paused" | "error";
  os: string;
  model: string;
  instanceId: string; // Unique instance ID (K8s ID or port number)
  uiUrl?: string;
  vncPort?: number;
  desktopService?: string; // K8s service name for VNC proxy
}

interface InstanceFromAPI {
  name: string;
  uiUrl: string;
  desktopUrl?: string;
  notes?: string;
  desktopService?: string; // K8s service name for VNC proxy
  instanceId?: string; // Unique instance ID from K8s
}

interface APIMessage {
  id: string;
  role: string;
  content: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }>;
  createdAt: string;
}

interface APITask {
  id: string;
  description: string;
  status: string;
  createdAt: string;
  messages?: APIMessage[];
}

const mockVaultItems: VaultItem[] = [
  { id: "1", name: "Zendesk", type: "API Key" },
  { id: "2", name: "Shopify", type: "OAuth" },
];

// Helper to extract text from API message content blocks
function extractMessageText(content: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }>): string {
  const parts: string[] = [];
  
  for (const block of content) {
    if (block.type === "text" && block.text) {
      parts.push(block.text);
    } else if (block.type === "tool_use" && block.name) {
      // Show tool use actions as status updates
      const actionName = block.name.replace(/_/g, " ").replace(/^computer /, "");
      if (block.input) {
        if (block.name === "computer_click_mouse" && block.input.coordinates) {
          const coords = block.input.coordinates as { x: number; y: number };
          parts.push(`🖱️ Clicking at (${coords.x}, ${coords.y})`);
        } else if (block.name === "computer_type_text" && block.input.text) {
          parts.push(`⌨️ Typing: "${String(block.input.text).slice(0, 50)}${String(block.input.text).length > 50 ? '...' : ''}"`);
        } else if (block.name === "computer_scroll") {
          parts.push(`📜 Scrolling ${block.input.direction || 'down'}`);
        } else if (block.name === "computer_take_screenshot") {
          parts.push(`📸 Taking screenshot`);
        } else {
          parts.push(`🔧 ${actionName}`);
        }
      } else {
        parts.push(`🔧 ${actionName}`);
      }
    } else if (block.type === "tool_result") {
      // Tool results (screenshots etc) - just note they were received
      parts.push(`✅ Action completed`);
    }
  }
  
  return parts.join("\n");
}

// Helper to convert API messages to our Message format
function convertAPIMessage(msg: APIMessage): Message {
  return {
    id: msg.id,
    role: msg.role === "user" ? "user" : "agent",
    content: extractMessageText(msg.content),
    timestamp: new Date(msg.createdAt),
  };
}

// Helper to convert UI URL to agent API URL
// UI ports end in 2 (e.g., 19992), Agent API ports end in 1 (e.g., 19991)
function getAgentApiUrl(uiUrl: string): string {
  // Replace the last digit of the port from 2 to 1
  return uiUrl.replace(/:(\d+)2(\/|$)/, ':$11$2');
}

// Desktop Viewer Component - embeds the instance's desktop page
function InstanceDesktopViewer({ 
  instanceUrl, 
  isInteractive, 
  desktopService 
}: { 
  instanceUrl?: string; 
  isInteractive: boolean;
  desktopService?: string; // K8s service name for VNC proxy 
}) {
  if (!instanceUrl && !desktopService) {
    return (
      <div className="flex h-full items-center justify-center text-white/40">
        No desktop available
      </div>
    );
  }

  // Build the embed URL
  // In K8s mode, we use the local /embed/desktop with target query param
  // In Docker mode, we use the instanceUrl directly
  let desktopUrl: string;
  
  if (desktopService) {
    // Kubernetes mode - use local embed page with target parameter
    const params = new URLSearchParams();
    if (isInteractive) params.set("interactive", "true");
    params.set("target", desktopService);
    desktopUrl = `/embed/desktop?${params.toString()}`;
  } else {
    // Docker mode - use instance's embed page
    desktopUrl = isInteractive 
      ? `${instanceUrl}/embed/desktop?interactive=true` 
      : `${instanceUrl}/embed/desktop`;
  }

  return (
    <iframe
      src={desktopUrl}
      className="w-full h-full border-0"
      title="Desktop Control"
      allow="clipboard-read; clipboard-write"
    />
  );
}

type TabType = "chat" | "desktop";

export default function AgentDetailPage() {
  const params = useParams();
  const agentId = params.id as string;
  
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [agent, setAgent] = useState<AgentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [vaultItems, setVaultItems] = useState<VaultItem[]>(mockVaultItems);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [agentStatus, setAgentStatus] = useState<AgentData["status"]>("paused");
  const [showAddVault, setShowAddVault] = useState(false);
  const [isControlling, setIsControlling] = useState(false);
  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [availableModels, setAvailableModels] = useState<Array<{provider: string; name: string; title: string; contextWindow: number}>>([]);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const processedMessageIds = useRef<Set<string>>(new Set());

  // Fetch real instance data from API
  const fetchInstanceData = useCallback(async () => {
    try {
      const [tasksRes, healthRes] = await Promise.all([
        fetch("/api/instances/tasks", { cache: "no-store" }),
        fetch("/api/instances/health", { cache: "no-store" }),
      ]);

      if (!tasksRes.ok) return;
      const allInstances: InstanceFromAPI[] = await tasksRes.json();

      const healthyUrls = new Set<string>();
      if (healthRes.ok) {
        const healthy: InstanceFromAPI[] = await healthRes.json();
        healthy.forEach((h) => healthyUrls.add(h.uiUrl));
      }

      // Get healthy instances
      const runningInstances = allInstances.filter((inst) => healthyUrls.has(inst.uiUrl));
      
      // Find the instance by unique ID
      // In K8s mode: instanceId is like "main" or "inst-xxxx"
      // In Docker mode: use port number from uiUrl
      const foundInst = runningInstances.find((inst) => {
        // Check instanceId first (K8s mode)
        if (inst.instanceId && inst.instanceId === agentId) {
          return true;
        }
        // Check desktopService as fallback (K8s mode)
        if (inst.desktopService && inst.desktopService === agentId) {
          return true;
        }
        // Fallback to port matching (Docker mode)
        const portMatch = inst.uiUrl.match(/:(\d+)(?:\/|$)/);
        return portMatch && portMatch[1] === agentId;
      });
      
      if (foundInst) {
        // Determine the unique ID for this instance
        const stableId = foundInst.instanceId || foundInst.desktopService || agentId;
        
        // Get renamed name from localStorage if exists
        let displayName = foundInst.name;
        if (typeof window !== "undefined") {
          try {
            const stored = localStorage.getItem("perspective_renamed_instances");
            if (stored) {
              const renamed = JSON.parse(stored);
              if (renamed[stableId]) {
                displayName = renamed[stableId];
              }
            }
          } catch {
            // ignore
          }
        }
        
        const agentData: AgentData = {
          id: agentId,
          name: displayName,
          description: foundInst.notes || "Autonomous agent",
          status: "running",
          os: "Linux",
          model: "", // Will be set from available models
          instanceId: stableId,
          uiUrl: foundInst.uiUrl,
          desktopService: foundInst.desktopService,
        };
        setAgent(agentData);
        setAgentStatus("running");
      }
    } catch (error) {
      console.error("Error fetching instance data:", error);
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    fetchInstanceData();
  }, [fetchInstanceData]);

  // Fetch available models from the agent
  const fetchModels = useCallback(async () => {
    if (!agent?.uiUrl) return;
    
    try {
      const agentApiUrl = getAgentApiUrl(agent.uiUrl);
      const modelsRes = await fetch(`${agentApiUrl}/tasks/models`, { cache: "no-store" });
      if (modelsRes.ok) {
        const models = await modelsRes.json();
        if (Array.isArray(models) && models.length > 0) {
          setAvailableModels(models);
        }
      }
    } catch (error) {
      console.error("Error fetching models:", error);
    }
  }, [agent?.uiUrl]);

  // Fetch tasks and messages from the agent when agent data is available
  const fetchTasksAndMessages = useCallback(async () => {
    if (!agent?.uiUrl) return;

    try {
      const agentApiUrl = getAgentApiUrl(agent.uiUrl);
      // Fetch recent tasks from the agent
      const tasksRes = await fetch(`${agentApiUrl}/tasks?limit=10`, { cache: "no-store" });
      if (!tasksRes.ok) return;
      
      const tasksData = await tasksRes.json();
      const tasks: APITask[] = tasksData.tasks || [];
      
      if (tasks.length > 0) {
        // Get the most recent active task or last task
        const activeTask = tasks.find(t => t.status === "ACTIVE" || t.status === "PENDING") || tasks[0];
        setCurrentTaskId(activeTask.id);
        
        // Fetch messages for this task
        const messagesRes = await fetch(`${agentApiUrl}/tasks/${activeTask.id}/messages`, { cache: "no-store" });
        if (messagesRes.ok) {
          const apiMessages: APIMessage[] = await messagesRes.json();
          const convertedMessages = apiMessages
            .map(convertAPIMessage)
            .filter(msg => msg.content.trim().length > 0);
          setMessages(convertedMessages);
          
          // Track processed message IDs
          convertedMessages.forEach(msg => processedMessageIds.current.add(msg.id));
        }
        
        // Update logs based on task activity
        const logEntries: LogEntry[] = tasks.slice(0, 6).map((task) => ({
          id: task.id,
          action: task.description.slice(0, 60) + (task.description.length > 60 ? "..." : ""),
          timestamp: new Date(task.createdAt),
          status: task.status === "COMPLETED" ? "success" : task.status === "ACTIVE" ? "pending" : "error",
        }));
        setLogs(logEntries);
      }
    } catch (error) {
      console.error("Error fetching tasks:", error);
    }
  }, [agent?.uiUrl]);

  // Poll for new messages when task is active
  useEffect(() => {
    if (!agent?.uiUrl || !currentTaskId) return;
    
    let isMounted = true;
    
    const pollMessages = async () => {
      if (!isMounted || !agent?.uiUrl || !currentTaskId) return;
      
      try {
        const agentApiUrl = getAgentApiUrl(agent.uiUrl);
        const messagesRes = await fetch(`${agentApiUrl}/tasks/${currentTaskId}/messages`, { cache: "no-store" });
        if (messagesRes.ok && isMounted) {
          const apiMessages: APIMessage[] = await messagesRes.json();
          const convertedMessages = apiMessages
            .map(convertAPIMessage)
            .filter(msg => msg.content.trim().length > 0);
          
          // Only update if we have new messages
          if (convertedMessages.length > 0) {
            setMessages(prev => {
              // Check if we have new messages by comparing length and last message ID
              const prevIds = new Set(prev.map(m => m.id));
              const hasNewMessages = convertedMessages.some(m => !prevIds.has(m.id));
              
              if (hasNewMessages || prev.length !== convertedMessages.length) {
                // Update processed IDs
                processedMessageIds.current.clear();
                convertedMessages.forEach(msg => processedMessageIds.current.add(msg.id));
                return convertedMessages;
              }
              return prev;
            });
          }
        }
        
        // Also check task status
        const taskRes = await fetch(`${agentApiUrl}/tasks/${currentTaskId}`, { cache: "no-store" });
        if (taskRes.ok && isMounted) {
          const task: APITask = await taskRes.json();
          if (task.status === "COMPLETED") {
            setAgentStatus("paused");
          } else if (task.status === "ACTIVE") {
            setAgentStatus("running");
          } else if (task.status === "FAILED" || task.status === "NEEDS_HELP") {
            setAgentStatus("error");
          }
        }
      } catch (error) {
        console.error("Error polling messages:", error);
      }
    };
    
    // Poll every 1 second while task is active for responsive updates
    const interval = setInterval(pollMessages, 1000);
    pollMessages(); // Initial poll
    
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [agent?.uiUrl, currentTaskId]);

  useEffect(() => {
    if (agent?.uiUrl) {
      fetchModels();
      fetchTasksAndMessages();
    }
  }, [agent?.uiUrl, fetchModels, fetchTasksAndMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !agent?.uiUrl || isSending) return;
    
    const messageContent = newMessage.trim();
    const tempMessageId = `user-${Date.now()}`;
    
    // Optimistically add the message to the UI immediately
    setMessages(prev => [...prev, {
      id: tempMessageId,
      role: "user",
      content: messageContent,
      timestamp: new Date(),
    }]);
    setNewMessage("");
    setIsSending(true);

    try {
      const agentApiUrl = getAgentApiUrl(agent.uiUrl);
      
      if (currentTaskId) {
        // Add message to existing task
        const response = await fetch(`${agentApiUrl}/tasks/${currentTaskId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: messageContent }),
        });
        
        if (!response.ok) {
          throw new Error("Failed to send message");
        }
        
        // The polling will pick up the new messages - no need to manually refresh
      } else {
        // Create a new task with this message as the description
        // Use the first available model from the agent
        if (availableModels.length === 0) {
          throw new Error("No AI models available. Please configure API keys in the agent.");
        }
        
        const modelName = availableModels[0].name; // Use just the model name string
        
        const response = await fetch(`${agentApiUrl}/tasks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: messageContent, model: modelName }),
        });
        
        if (!response.ok) {
          const errorText = await response.text();
          console.error("Task creation failed:", errorText);
          throw new Error("Failed to create task");
        }
        
        const newTask = await response.json();
        setCurrentTaskId(newTask.id);
      }
      
      setAgentStatus("running");
    } catch (error) {
      console.error("Error sending message:", error);
      // Add error message
      setMessages(prev => [...prev, {
        id: `error-${Date.now()}`,
        role: "agent",
        content: error instanceof Error ? error.message : "Sorry, there was an error. Please try again.",
        timestamp: new Date(),
      }]);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const formatTime = (date: Date) => {
    const diff = Date.now() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return date.toLocaleDateString();
  };

  const getStatusColor = (status: AgentData["status"]) => {
    switch (status) {
      case "running": return "bg-green-500";
      case "paused": return "bg-yellow-500";
      case "error": return "bg-red-500";
    }
  };

  // Render mobile header helper
  const renderMobileHeader = () => (
    <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-[#0a0a0a]/95 backdrop-blur border-b border-white/10 flex items-center justify-between px-4 z-50">
      <button
        onClick={() => setSidebarOpen(true)}
        className="p-2 rounded-lg hover:bg-white/10 transition-colors"
      >
        <Menu01Icon className="h-6 w-6 text-white" />
      </button>
      <span className="text-lg font-medium text-white" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>
        perspective
      </span>
      <div className="w-10" />
    </div>
  );

  // Render responsive sidebar
  const renderSidebar = () => (
    <>
      {sidebarOpen && (
        <div 
          className="lg:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <div className={`
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out
        lg:translate-x-0
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>
    </>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a]">
        {renderMobileHeader()}
        {renderSidebar()}
        <main className="lg:ml-64 min-h-screen p-4 sm:p-8 pt-16 lg:pt-8">
          <div className="flex flex-col items-center justify-center py-20">
            <Loading03Icon className="h-8 w-8 text-amber-500 animate-spin mb-4" />
            <p className="text-white/60">Loading agent...</p>
          </div>
        </main>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="min-h-screen bg-[#0a0a0a]">
        {renderMobileHeader()}
        {renderSidebar()}
        <main className="lg:ml-64 min-h-screen p-4 sm:p-8 pt-16 lg:pt-8">
        <div className="flex flex-col items-center justify-center py-20">
            <p className="mb-4 text-white/60">Agent not found.</p>
          <Link href="/">
            <Button variant="outline" className="border-white/10 text-white hover:bg-white/5">
              <ArrowLeft01Icon className="mr-2 h-4 w-4" />
              Back to Operations Hub
            </Button>
          </Link>
        </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a]">
      {renderMobileHeader()}
      {renderSidebar()}
      
      <main className="lg:ml-64 min-h-screen flex flex-col pt-14 lg:pt-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 px-4 sm:px-6 py-4">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-white/60 hover:text-white transition-colors">
              <ArrowLeft01Icon className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="text-xl font-semibold text-white" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>
                {agent.name}
              </h1>
              <p className="text-sm text-white/60">{agent.description}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10">
              <span className={`h-2 w-2 rounded-full ${getStatusColor(agentStatus)}`} />
              <span className="text-sm text-white capitalize">{agentStatus}</span>
            </div>
          <Button
              onClick={() => setAgentStatus(agentStatus === "running" ? "paused" : "running")}
            variant="outline"
            className="border-white/10 text-white hover:bg-white/5"
          >
              {agentStatus === "running" ? (
              <>
                <PauseIcon className="mr-2 h-4 w-4" />
                Pause
              </>
            ) : (
              <>
                <PlayIcon className="mr-2 h-4 w-4" />
                Start
              </>
            )}
          </Button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-white/10 px-4 sm:px-6 overflow-x-auto">
          <button
            onClick={() => setActiveTab("chat")}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "chat"
                ? "border-amber-500 text-white"
                : "border-transparent text-white/60 hover:text-white"
            }`}
          >
            <Message01Icon className="h-4 w-4" />
            Chat & Context
          </button>
          <button
            onClick={() => setActiveTab("desktop")}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "desktop"
                ? "border-amber-500 text-white"
                : "border-transparent text-white/60 hover:text-white"
            }`}
          >
            <ComputerIcon className="h-4 w-4" />
            Desktop Control
          </button>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Column - Chat or Desktop */}
          <div className="flex-1 flex flex-col lg:border-r border-white/10 min-h-[50vh] lg:min-h-0">
            {activeTab === "chat" ? (
              <>
                
                {/* Chat Messages */}
                <div ref={chatContainerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-xl px-4 py-3 ${
                          msg.role === "user"
                            ? "text-white"
                            : "bg-white/10 text-white"
                        }`}
                      >
                        <p className="text-sm">{msg.content}</p>
                        <p className="text-xs mt-1 opacity-60">{formatTime(msg.timestamp)}</p>
                      </div>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
                
                {/* Chat Input */}
                <div className="border-t border-white/10 p-4">
                  <div className="flex gap-3">
                    <textarea
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="Give context or instructions to the agent..."
                      className="flex-1 resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-amber-500 focus:outline-none"
                      rows={2}
                    />
                    <Button
                      onClick={handleSendMessage}
                      className="gradient-btn px-4 text-white border-0"
                      disabled={!newMessage.trim() || isSending}
                    >
                      {isSending ? (
                        <Loading03Icon className="h-5 w-5 animate-spin relative z-10" />
                      ) : (
                        <SentIcon className="h-5 w-5 relative z-10" />
                      )}
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Desktop Control View */}
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className={`h-2 w-2 rounded-full ${isControlling ? "bg-green-500" : "bg-yellow-500"}`} />
                    <span className="text-sm text-white">
                      {isControlling ? "You are controlling the desktop" : "View only mode"}
                    </span>
                  </div>
                  <Button
                    onClick={() => setIsControlling(!isControlling)}
                    variant="outline"
                    className={`border-white/10 text-white hover:bg-white/5 ${isControlling ? "bg-amber-600/20 border-amber-500" : ""}`}
                  >
                    <WavingHand01Icon className="mr-2 h-4 w-4" />
                    {isControlling ? "Release Control" : "Take Control"}
                  </Button>
                </div>
                
                {/* Full Desktop Viewer */}
                <div className="flex-1 bg-black">
                  <InstanceDesktopViewer instanceUrl={agent.uiUrl} isInteractive={isControlling} desktopService={agent.desktopService} />
                </div>
              </>
            )}
          </div>

          {/* Right Column - Vault, Settings, Logs */}
          <div className="w-full lg:w-96 flex flex-col overflow-hidden border-t lg:border-t-0 border-white/10">
            {/* Vault Items */}
            <div className="border-b border-white/10 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-medium text-white flex items-center gap-2">
                  <LockPasswordIcon className="h-4 w-4" />
                  Vault Items
                </h3>
            <button
                  onClick={() => setShowAddVault(!showAddVault)}
                  className="text-white/60 hover:text-white transition-colors"
            >
                  {showAddVault ? <Cancel01Icon className="h-4 w-4" /> : <Add01Icon className="h-4 w-4" />}
            </button>
          </div>
              
              <div className="flex flex-wrap gap-2">
                {vaultItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white"
                  >
                    <span>{item.name}</span>
                  </div>
                ))}
                {showAddVault && (
                  <button
                    onClick={() => {
                      setVaultItems([...vaultItems, { id: String(Date.now()), name: "New Service", type: "API Key" }]);
                      setShowAddVault(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-white/20 text-sm text-white/60 hover:border-amber-500 hover:text-white transition-colors"
                  >
                    <Add01Icon className="h-4 w-4" />
                    Add credential
                  </button>
                )}
              </div>
            </div>

            {/* Settings */}
            <div className="border-b border-white/10 p-4">
              <h3 className="text-sm font-medium text-white flex items-center gap-2 mb-3">
                <Settings02Icon className="h-4 w-4" />
                Settings
              </h3>
              
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-white/60">OS</span>
                  <select className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:border-amber-500 focus:outline-none">
                    <option value="linux">Linux</option>
                    <option value="windows">Windows</option>
                    <option value="macos">macOS</option>
                  </select>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-white/60">Model</span>
                  <select className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:border-amber-500 focus:outline-none">
                    {availableModels.length > 0 ? (
                      availableModels.map((model) => (
                        <option key={model.name} value={model.name}>{model.title}</option>
                      ))
                    ) : (
                      <option value="">No models available</option>
                    )}
                  </select>
            </div>
          </div>
        </div>

            {/* Logs */}
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="p-4 border-b border-white/10">
                <h3 className="text-sm font-medium text-white">Logs</h3>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
                <div className="space-y-3">
                  {logs.map((log, index) => (
                    <div key={log.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                        <div className={`h-2 w-2 rounded-full ${
                          log.status === "success" ? "bg-green-500" :
                          log.status === "pending" ? "bg-yellow-500" : "bg-red-500"
                        }`} />
                        {index < logs.length - 1 && <div className="flex-1 w-px bg-white/10" />}
                  </div>
                      <div className="flex-1 pb-3">
                        <p className="text-sm text-white">{log.action}</p>
                        <p className="text-xs text-white/40 mt-0.5">{formatTime(log.timestamp)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
            </div>
          </div>
        </div>
      </main>
      </div>
  );
}
