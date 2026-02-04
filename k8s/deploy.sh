#!/bin/bash
set -e

# Perspective Kubernetes Deployment Script for GCP
# Usage: ./deploy.sh [dev|prod] [apply|delete]

ENVIRONMENT=${1:-dev}
ACTION=${2:-apply}

# Configuration
PROJECT_ID=${GCP_PROJECT_ID:-"your-project-id"}
REGION=${GCP_REGION:-"us-central1"}
CLUSTER_NAME=${GKE_CLUSTER_NAME:-"perspective-cluster"}

echo "=========================================="
echo "Perspective Kubernetes Deployment"
echo "=========================================="
echo "Environment: $ENVIRONMENT"
echo "Action: $ACTION"
echo "Project: $PROJECT_ID"
echo "Region: $REGION"
echo "Cluster: $CLUSTER_NAME"
echo "=========================================="

# Check prerequisites
check_prerequisites() {
    echo "Checking prerequisites..."
    
    if ! command -v kubectl &> /dev/null; then
        echo "Error: kubectl is not installed"
        exit 1
    fi
    
    if ! command -v gcloud &> /dev/null; then
        echo "Error: gcloud is not installed"
        exit 1
    fi
    
    if ! command -v kustomize &> /dev/null; then
        echo "Warning: kustomize not found, using kubectl kustomize"
        USE_KUBECTL_KUSTOMIZE=true
    fi
    
    echo "Prerequisites check passed!"
}

# Connect to GKE cluster
connect_cluster() {
    echo "Connecting to GKE cluster..."
    gcloud container clusters get-credentials $CLUSTER_NAME \
        --region=$REGION \
        --project=$PROJECT_ID
    
    # Verify connection
    kubectl cluster-info
    echo "Connected to cluster!"
}

# Deploy with Kustomize
deploy() {
    echo "Deploying to $ENVIRONMENT environment..."
    
    OVERLAY_PATH="overlays/$ENVIRONMENT"
    
    if [ ! -d "$OVERLAY_PATH" ]; then
        echo "Error: Overlay not found at $OVERLAY_PATH"
        exit 1
    fi
    
    if [ "$USE_KUBECTL_KUSTOMIZE" = true ]; then
        kubectl $ACTION -k $OVERLAY_PATH
    else
        kustomize build $OVERLAY_PATH | kubectl $ACTION -f -
    fi
    
    echo "Deployment complete!"
}

# Wait for pods to be ready
wait_for_ready() {
    if [ "$ACTION" = "apply" ]; then
        echo "Waiting for pods to be ready..."
        
        NAMESPACE="perspective"
        if [ "$ENVIRONMENT" = "dev" ]; then
            NAMESPACE="perspective-dev"
        fi
        
        kubectl wait --for=condition=ready pod \
            -l app.kubernetes.io/part-of=perspective-platform \
            -n $NAMESPACE \
            --timeout=300s || true
        
        echo "Current pod status:"
        kubectl get pods -n $NAMESPACE
        
        echo "Services:"
        kubectl get services -n $NAMESPACE
        
        echo "Ingress:"
        kubectl get ingress -n $NAMESPACE
    fi
}

# Create secrets interactively
create_secrets() {
    echo "Creating secrets..."
    
    NAMESPACE="perspective"
    if [ "$ENVIRONMENT" = "dev" ]; then
        NAMESPACE="perspective-dev"
    fi
    
    # Create namespace if it doesn't exist
    kubectl create namespace $NAMESPACE --dry-run=client -o yaml | kubectl apply -f -
    
    echo "Enter the following secrets (or press Enter to skip):"
    
    read -p "DATABASE_PASSWORD: " -s DB_PASS
    echo
    read -p "ANTHROPIC_API_KEY: " -s ANTHROPIC_KEY
    echo
    read -p "OPENAI_API_KEY: " -s OPENAI_KEY
    echo
    read -p "GEMINI_API_KEY: " -s GEMINI_KEY
    echo
    read -p "SUPABASE_URL: " SUPABASE_URL
    read -p "SUPABASE_ANON_KEY: " -s SUPABASE_KEY
    echo
    
    kubectl create secret generic perspective-secrets \
        --namespace=$NAMESPACE \
        --from-literal=DATABASE_PASSWORD="${DB_PASS:-changeme}" \
        --from-literal=ANTHROPIC_API_KEY="${ANTHROPIC_KEY:-}" \
        --from-literal=OPENAI_API_KEY="${OPENAI_KEY:-}" \
        --from-literal=GEMINI_API_KEY="${GEMINI_KEY:-}" \
        --from-literal=SUPABASE_URL="${SUPABASE_URL:-}" \
        --from-literal=SUPABASE_ANON_KEY="${SUPABASE_KEY:-}" \
        --dry-run=client -o yaml | kubectl apply -f -
    
    echo "Secrets created!"
}

# Show usage
usage() {
    echo "Usage: $0 [environment] [action]"
    echo ""
    echo "Environments:"
    echo "  dev   - Development environment"
    echo "  prod  - Production environment"
    echo ""
    echo "Actions:"
    echo "  apply   - Deploy or update resources"
    echo "  delete  - Delete all resources"
    echo "  secrets - Create secrets interactively"
    echo ""
    echo "Environment variables:"
    echo "  GCP_PROJECT_ID    - GCP project ID"
    echo "  GCP_REGION        - GCP region (default: us-central1)"
    echo "  GKE_CLUSTER_NAME  - GKE cluster name (default: perspective-cluster)"
}

# Main
main() {
    case "$ACTION" in
        apply|delete)
            check_prerequisites
            connect_cluster
            deploy
            wait_for_ready
            ;;
        secrets)
            check_prerequisites
            connect_cluster
            create_secrets
            ;;
        help|--help|-h)
            usage
            ;;
        *)
            echo "Unknown action: $ACTION"
            usage
            exit 1
            ;;
    esac
}

# Change to script directory
cd "$(dirname "$0")"

main
