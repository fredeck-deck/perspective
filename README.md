# Perspective

**Autonomous agent platform for managing AI-powered desktop instances at scale**

---

## ⚠️ HOW TO DEPLOY CHANGES TO PRODUCTION

**Deployment Method: GKE (Google Kubernetes Engine)**

This project runs on **Kubernetes (GKE)**, NOT a VM. There is no SSH required. 

### Step-by-Step Deployment Process:

**1. Authenticate with Google Cloud (one-time setup):**
```bash
gcloud auth login
gcloud auth configure-docker northamerica-northeast1-docker.pkg.dev
gcloud container clusters get-credentials perspective-cluster \
  --region northamerica-northeast1 \
  --project ethereal-app-378518
```

**2. Build the Docker image and push to Artifact Registry:**

For **UI changes** (`packages/bytebot-ui/`):
```bash
docker buildx build --platform linux/amd64 \
  -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-ui:latest \
  -f packages/bytebot-ui/Dockerfile packages/ --push
```

For **Agent changes** (`packages/bytebot-agent/`):
```bash
docker buildx build --platform linux/amd64 \
  -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-agent:latest \
  -f packages/bytebot-agent/Dockerfile packages/ --push
```

For **Desktop changes** (`docker/desktop-custom/`):
```bash
docker buildx build --platform linux/amd64 \
  -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-desktop:latest \
  -f docker/desktop-custom/Dockerfile docker/desktop-custom/ --push
```

**3. Restart the Kubernetes deployment to pull the new image:**

```bash
# For UI
kubectl rollout restart deployment/perspective-ui -n perspective
kubectl rollout status deployment/perspective-ui -n perspective

# For Agent
kubectl rollout restart deployment/perspective-agent -n perspective
kubectl rollout status deployment/perspective-agent -n perspective

# For Desktop
kubectl rollout restart deployment/perspective-desktop -n perspective
kubectl rollout status deployment/perspective-desktop -n perspective
```

**4. Verify deployment:**
```bash
kubectl get pods -n perspective
kubectl logs -f deployment/perspective-ui -n perspective
```

### Quick Reference Table

| What Changed | Build Command | Restart Command |
|--------------|---------------|-----------------|
| `packages/bytebot-ui/` | `docker buildx build --platform linux/amd64 -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-ui:latest -f packages/bytebot-ui/Dockerfile packages/ --push` | `kubectl rollout restart deployment/perspective-ui -n perspective` |
| `packages/bytebot-agent/` | `docker buildx build --platform linux/amd64 -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-agent:latest -f packages/bytebot-agent/Dockerfile packages/ --push` | `kubectl rollout restart deployment/perspective-agent -n perspective` |
| `docker/desktop-custom/` | `docker buildx build --platform linux/amd64 -t northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective/bytebot-desktop:latest -f docker/desktop-custom/Dockerfile docker/desktop-custom/ --push` | `kubectl rollout restart deployment/perspective-desktop -n perspective` |

---

## 🔧 Google Cloud Configuration

| Setting | Value |
|---------|-------|
| **GCP Project ID** | `ethereal-app-378518` |
| **Region** | `northamerica-northeast1` (Montreal) |
| **GKE Cluster** | `perspective-cluster` |
| **Namespace** | `perspective` |
| **Artifact Registry** | `northamerica-northeast1-docker.pkg.dev/ethereal-app-378518/perspective` |
| **Live Application URL** | http://34.8.15.182 |
| **GitHub Repository** | https://github.com/ygdotcom/everyonebytethebot.git |
| **Git Remote Name** | `everyonebytethebot` |

---

## Overview

Perspective is a self-hosted platform for deploying and managing multiple autonomous AI agents, each running in isolated virtual desktop environments. Control agents via natural language, monitor their activities in real-time, and scale across cloud infrastructure.

### Key Features

- **Operations Hub** - Central dashboard to monitor and control all agent instances
- **Live Desktop Streaming** - Real-time VNC preview of all running agents
- **AI-Powered Automation** - Natural language task execution using Claude, GPT, or Gemini
- **Dynamic Instance Spawning** - Create and destroy agent instances on-demand
- **User Authentication** - Supabase-powered auth with user-specific instances
- **Responsive Design** - Works on desktop, tablet, and mobile devices
- **Kubernetes Native** - Designed for cloud-scale deployment on GKE

---

## Local Development

### Quick Start

1. **Run the setup script:**
```bash
   ./setup.sh
   ```

2. **Edit `docker/.env`** and add your API keys:
   - `ANTHROPIC_API_KEY` (required)
   - `NEXT_PUBLIC_SUPABASE_URL` (required)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (required)

3. **Start the services:**
   ```bash
   cd docker
   docker compose -f docker-compose.yml up -d
   ```

4. **Access the application:**
   - UI: http://localhost:19992
   - Desktop VNC: http://localhost:19990
   - Agent API: http://localhost:19991

### Detailed Setup Guide

For comprehensive setup instructions, prerequisites, and troubleshooting, see **[LOCAL_SETUP.md](./LOCAL_SETUP.md)**.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     Operations Hub (UI)                          │
│                    http://34.8.15.182                            │
└─────────────────────────────────────────────────────────────────┘
                              │
         ┌────────────────────┼────────────────────┐
         │                    │                    │
         ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│   Agent N       │  │   Agent N+1     │  │   Agent N+2     │
├─────────────────┤  ├─────────────────┤  ├─────────────────┤
│ Desktop (VNC)   │  │ Desktop (VNC)   │  │ Desktop (VNC)   │
│ Agent API       │  │ Agent API       │  │ Agent API       │
│ PostgreSQL      │  │ PostgreSQL      │  │ PostgreSQL      │
└─────────────────┘  └─────────────────┘  └─────────────────┘
     (per user)           (per user)           (per user)
```

### Components

| Component | Description | Port |
|-----------|-------------|------|
| **UI (Next.js)** | Operations Hub dashboard | 9992 |
| **Agent (NestJS)** | AI task execution engine | 9991 |
| **Desktop** | Ubuntu + XFCE + Firefox (VNC) | 9990 |
| **PostgreSQL** | Task and session storage | 5432 |

---

## Environment Variables

#### UI (packages/bytebot-ui)

| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key |
| `BYTEBOT_AGENT_BASE_URL` | Agent API URL (e.g., `http://perspective-agent:9991`) |
| `BYTEBOT_DESKTOP_VNC_URL` | Desktop VNC URL (e.g., `http://perspective-desktop:9990/websockify`) |
| `KUBERNETES_NAMESPACE` | K8s namespace for dynamic instances |

#### Agent (packages/bytebot-agent)

| Variable | Description |
|----------|-------------|
| `ANTHROPIC_API_KEY` | Claude API key |
| `OPENAI_API_KEY` | OpenAI API key |
| `GEMINI_API_KEY` | Google Gemini API key |
| `DATABASE_URL` | PostgreSQL connection string |
| `BYTEBOT_DESKTOP_URL` | Desktop control URL |

---

## Kubernetes Commands

```bash
# Get all pods
kubectl get pods -n perspective

# Get logs
kubectl logs -f deployment/perspective-ui -n perspective
kubectl logs -f deployment/perspective-agent -n perspective
kubectl logs -f deployment/perspective-desktop -n perspective

# Exec into pod
kubectl exec -it deployment/perspective-ui -n perspective -- /bin/sh

# Delete stuck deployments (user-spawned agents)
kubectl delete deployment -n perspective -l app.kubernetes.io/managed-by=perspective-ui

# Scale deployments
kubectl scale deployment perspective-ui -n perspective --replicas=0
kubectl scale deployment perspective-ui -n perspective --replicas=1

# Check events for debugging
kubectl get events -n perspective --sort-by='.lastTimestamp'

# Describe a pod for detailed info
kubectl describe pod <pod-name> -n perspective
```

---

## Project Structure

```
├── docker/                    # Docker compose files
│   ├── docker-compose.yml     # Main compose file
│   └── desktop-custom/        # Custom desktop with wallpaper
│       ├── Dockerfile
│       └── wallpaper.jpg      # Default desktop wallpaper
├── k8s/                       # Kubernetes manifests
│   ├── base/                  # Base resources
│   │   ├── ui.yaml            # UI deployment & service
│   │   ├── agent.yaml         # Agent deployment & service
│   │   ├── desktop.yaml       # Desktop deployment & service
│   │   ├── postgres.yaml      # PostgreSQL statefulset
│   │   ├── secrets.yaml       # Secret references
│   │   └── ingress.yaml       # Ingress configuration
│   └── overlays/
│       └── prod/              # Production overlay
├── packages/
│   ├── bytebot-ui/            # Next.js frontend
│   │   ├── src/
│   │   │   ├── app/           # Next.js app router pages
│   │   │   ├── components/    # React components
│   │   │   ├── lib/           # Utilities (kubernetes.ts, auth.ts)
│   │   │   └── contexts/      # React contexts (AuthContext)
│   │   ├── server.ts          # Custom server with VNC proxy
│   │   └── Dockerfile
│   ├── bytebot-agent/         # NestJS backend
│   │   ├── src/
│   │   ├── prisma/            # Database schema
│   │   └── Dockerfile
│   └── shared/                # Shared types
└── README.md
```

---

## Git Workflow

```bash
# Push changes to the repository
git add -A
git commit -m "your commit message"
git push everyonebytethebot main
```

---

## Troubleshooting

### Pods not starting

```bash
kubectl describe pod <pod-name> -n perspective
kubectl get events -n perspective --sort-by='.lastTimestamp'
```

### VNC not connecting

1. Check desktop pod is running: `kubectl get pods -n perspective | grep desktop`
2. Check VNC port: Desktop should expose port 9990
3. Verify websockify is running inside the desktop container

### Authentication issues

1. Verify Supabase credentials in secrets
2. Check browser console for auth errors
3. Clear browser cookies and retry

### Instances not spawning

1. Check UI pod logs: `kubectl logs deployment/perspective-ui -n perspective`
2. Verify RBAC permissions: `kubectl auth can-i create deployments -n perspective --as system:serviceaccount:perspective:perspective-ui`

---

## Kubernetes Secrets

```bash
# Create/update secrets
kubectl create secret generic perspective-secrets -n perspective \
  --from-literal=POSTGRES_PASSWORD=your-password \
  --from-literal=ANTHROPIC_API_KEY=your-key \
  --from-literal=NEXT_PUBLIC_SUPABASE_URL=your-url \
  --from-literal=NEXT_PUBLIC_SUPABASE_ANON_KEY=your-key \
  --dry-run=client -o yaml | kubectl apply -f -
```

---

## License

Apache 2.0

## Credits

Based on [Bytebot](https://github.com/bytebot-ai/bytebot) by Tantl Labs.
