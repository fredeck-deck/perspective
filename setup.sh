#!/bin/bash

# Perspective Local Development Setup Script
# This script helps set up the project for local development

set -e

echo "🚀 Setting up Perspective for local development..."
echo ""

# Check prerequisites
echo "📋 Checking prerequisites..."

# Check Docker
if ! command -v docker &> /dev/null; then
    echo "❌ Docker is not installed. Please install Docker Desktop:"
    echo "   macOS: brew install --cask docker"
    echo "   Or download from: https://www.docker.com/products/docker-desktop/"
    exit 1
fi

if ! docker info &> /dev/null; then
    echo "❌ Docker is not running. Please start Docker Desktop."
    exit 1
fi

echo "✅ Docker is installed and running"

# Check Docker Compose
if ! docker compose version &> /dev/null && ! docker-compose version &> /dev/null; then
    echo "❌ Docker Compose is not available"
    exit 1
fi

echo "✅ Docker Compose is available"

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js v20 or higher:"
    echo "   macOS: brew install node@20"
    echo "   Or use nvm: nvm install 20"
    exit 1
fi

NODE_VERSION=$(node --version | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
    echo "❌ Node.js version is too old. Please install Node.js v20 or higher"
    exit 1
fi

echo "✅ Node.js $(node --version) is installed"

# Check npm
if ! command -v npm &> /dev/null; then
    echo "❌ npm is not installed"
    exit 1
fi

echo "✅ npm $(npm --version) is installed"
echo ""

# Create .env file if it doesn't exist
if [ ! -f "docker/.env" ]; then
    echo "📝 Creating docker/.env file..."
    cat > docker/.env << 'EOF'
# AI Provider API Keys (at least one is required)
# Get your API key from: https://console.anthropic.com/
ANTHROPIC_API_KEY=your-anthropic-api-key-here

# Optional: Alternative AI providers
# OPENAI_API_KEY=your-openai-api-key-here
# GEMINI_API_KEY=your-gemini-api-key-here

# Supabase Configuration (required for authentication)
# Get these from: https://supabase.com/dashboard/project/_/settings/api
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key-here

# Database Configuration (defaults work for local development)
DATABASE_URL=postgresql://postgres:postgres@postgres:5432/bytebotdb

# Desktop Configuration
BYTEBOT_DESKTOP_BASE_URL=http://bytebot-desktop:9990
BYTEBOT_DESKTOP_VNC_URL=http://bytebot-desktop:9990/websockify

# Agent Configuration
BYTEBOT_AGENT_BASE_URL=http://bytebot-agent:9991
EOF
    echo "✅ Created docker/.env file"
    echo "⚠️  Please edit docker/.env and add your API keys before continuing"
    echo ""
else
    echo "✅ docker/.env file already exists"
    echo ""
fi

# Install dependencies
echo "📦 Installing dependencies..."
echo ""

# Install shared package first
echo "Installing shared package..."
cd packages/shared
if [ ! -d "node_modules" ]; then
    npm install
else
    echo "  Dependencies already installed, skipping..."
fi
cd ../..

# Install UI dependencies
echo "Installing UI dependencies..."
cd packages/bytebot-ui
if [ ! -d "node_modules" ]; then
    npm install
else
    echo "  Dependencies already installed, skipping..."
fi
cd ../..

# Install Agent dependencies
echo "Installing Agent dependencies..."
cd packages/bytebot-agent
if [ ! -d "node_modules" ]; then
    npm install
else
    echo "  Dependencies already installed, skipping..."
fi
cd ../..

echo ""
echo "✅ All dependencies installed"
echo ""

# Build shared package
echo "🔨 Building shared package..."
cd packages/shared
npm run build
cd ../..

echo ""
echo "✅ Setup complete!"
echo ""
echo "📚 Next steps:"
echo "   1. Edit docker/.env and add your API keys:"
echo "      - ANTHROPIC_API_KEY (required)"
echo "      - NEXT_PUBLIC_SUPABASE_URL (required)"
echo "      - NEXT_PUBLIC_SUPABASE_ANON_KEY (required)"
echo ""
echo "   2. Start the services:"
echo "      cd docker"
echo "      docker compose -f docker-compose.yml up -d"
echo ""
echo "   3. Access the application:"
echo "      - UI: http://localhost:19992"
echo "      - Desktop VNC: http://localhost:19990"
echo "      - Agent API: http://localhost:19991"
echo ""
echo "   For development mode (UI and Agent run locally):"
echo "      See LOCAL_SETUP.md for detailed instructions"
echo ""
echo "📖 For more information, see LOCAL_SETUP.md"
