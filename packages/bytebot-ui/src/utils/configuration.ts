// Configuration utility for accessing stored settings

const STORAGE_KEY = "perspective_configuration";

export interface Configuration {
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

export const defaultConfig: Configuration = {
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

export function getConfiguration(): Configuration {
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

export function saveConfiguration(config: Configuration): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

// Model display names mapping
export const modelDisplayNames: Record<string, string> = {
  "claude-3.5-sonnet": "Claude 3.5 Sonnet",
  "claude-3-opus": "Claude 3 Opus",
  "claude-3-haiku": "Claude 3 Haiku",
  "gpt-4-turbo": "GPT-4 Turbo",
  "gpt-4o": "GPT-4o",
  "gemini-pro": "Gemini Pro",
};

// Get the model object format expected by the agent API
export function getModelForAPI(modelId: string): { id: string; name: string } {
  return {
    id: modelId,
    name: modelDisplayNames[modelId] || modelId,
  };
}
