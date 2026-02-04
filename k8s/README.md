# Perspective - Kubernetes Deployment for GCP

This directory contains Kubernetes manifests for deploying Perspective to Google Cloud Platform (GKE).

## Prerequisites

1. **Google Cloud SDK** installed and configured
2. **kubectl** installed
3. **Kustomize** installed (or use kubectl's built-in kustomize)
4. A GCP project with billing enabled
5. GKE API enabled

## Quick Start

### 1. Create GKE Cluster

```bash
# Set your project
export PROJECT_ID=your-project-id
export REGION=us-central1
export CLUSTER_NAME=perspective-cluster

gcloud config set project $PROJECT_ID

# Create GKE Autopilot cluster (recommended for simplicity)
gcloud container clusters create-auto $CLUSTER_NAME \
  --region=$REGION \
  --project=$PROJECT_ID

# Or create Standard cluster (more control)
gcloud container clusters create $CLUSTER_NAME \
  --region=$REGION \
  --num-nodes=3 \
  --machine-type=e2-standard-4 \
  --enable-autoscaling \
  --min-nodes=1 \
  --max-nodes=10

# Get credentials
gcloud container clusters get-credentials $CLUSTER_NAME --region=$REGION
```

### 2. Set Up Artifact Registry (for custom images)

```bash
# Create repository
gcloud artifacts repositories create perspective \
  --repository-format=docker \
  --location=$REGION

# Configure Docker auth
gcloud auth configure-docker ${REGION}-docker.pkg.dev

# Tag and push images
docker tag ghcr.io/bytebot-ai/bytebot-ui:edge ${REGION}-docker.pkg.dev/${PROJECT_ID}/perspective/bytebot-ui:latest
docker push ${REGION}-docker.pkg.dev/${PROJECT_ID}/perspective/bytebot-ui:latest

# Repeat for other images...
```

### 3. Create Secrets

```bash
# Create secrets (replace with actual values)
kubectl create namespace perspective

kubectl create secret generic perspective-secrets \
  --namespace=perspective \
  --from-literal=DATABASE_PASSWORD=your-secure-password \
  --from-literal=ANTHROPIC_API_KEY=your-anthropic-key \
  --from-literal=OPENAI_API_KEY=your-openai-key \
  --from-literal=GEMINI_API_KEY=your-gemini-key \
  --from-literal=SUPABASE_URL=https://your-project.supabase.co \
  --from-literal=SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 4. Deploy

```bash
# Deploy to dev environment
kubectl apply -k overlays/dev

# Deploy to production
kubectl apply -k overlays/prod

# Check status
kubectl get pods -n perspective
kubectl get services -n perspective
kubectl get ingress -n perspective
```

### 5. Configure DNS

After deployment, get the external IP:

```bash
kubectl get ingress -n perspective
```

Create a DNS A record pointing your domain to this IP.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     GKE Cluster                              │
│                                                              │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │  Ingress    │──│  UI Pod     │──│  Agent Pod  │         │
│  │  (GCE LB)   │  │  (Next.js)  │  │  (NestJS)   │         │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
│         │                │                │                  │
│         │                │                │                  │
│         ▼                ▼                ▼                  │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │  Desktop    │  │  PostgreSQL │  │  Dynamic    │         │
│  │  (VNC/X11)  │  │  (PVC)      │  │  Instances  │         │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

## Dynamic Instance Management

The UI pod has RBAC permissions to create/delete agent instances dynamically.
When a user clicks "Add Agent", the UI creates:

1. A new Desktop Deployment + Service
2. A new Agent Deployment + Service

These are labeled with `instance-id` for easy management and cleanup.

## Production Considerations

### Database

For production, consider using **Cloud SQL** instead of in-cluster PostgreSQL:

```bash
# Create Cloud SQL instance
gcloud sql instances create perspective-db \
  --database-version=POSTGRES_16 \
  --tier=db-f1-micro \
  --region=$REGION

# Create database
gcloud sql databases create bytebotdb --instance=perspective-db
```

Then update the agent deployment to use Cloud SQL Proxy sidecar.

### Secrets Management

For production, use **GCP Secret Manager** with Workload Identity:

```bash
# Create secret
echo -n "your-api-key" | gcloud secrets create anthropic-api-key --data-file=-

# Grant access to workload identity
gcloud secrets add-iam-policy-binding anthropic-api-key \
  --member="serviceAccount:perspective-ui@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

### Monitoring

Enable Cloud Monitoring and Logging:

```bash
gcloud container clusters update $CLUSTER_NAME \
  --enable-stackdriver-kubernetes \
  --region=$REGION
```

### Autoscaling

The desktop pods are resource-intensive. Consider:

1. Horizontal Pod Autoscaler for UI/Agent
2. Node autoscaling for desktop pods
3. Pod Disruption Budgets for high availability

## Troubleshooting

```bash
# Check pod logs
kubectl logs -n perspective deployment/perspective-ui

# Check events
kubectl get events -n perspective --sort-by='.lastTimestamp'

# Debug a pod
kubectl exec -it -n perspective deployment/perspective-ui -- /bin/sh

# Check ingress status
kubectl describe ingress -n perspective perspective-ingress
```

## Cost Optimization

1. Use **Spot VMs** for non-production workloads
2. Use **Autopilot** for automatic resource management
3. Implement **idle instance cleanup** (terminate unused agent instances)
4. Use **Preemptible nodes** for desktop workloads
