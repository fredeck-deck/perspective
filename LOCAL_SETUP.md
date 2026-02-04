# Local Development Setup Guide

This guide will help you set up the Perspective project for local development.

## Prerequisites

Before you begin, ensure you have the following installed:

### 1. Docker & Docker Compose

**macOS:**
```bash
# Install Docker Desktop for Mac
# Download from: https://www.docker.com/products/docker-desktop/
# Or use Homebrew:
brew install --cask docker
```

**Verify installation:**
```bash
docker --version
docker compose version
```

### 2. Node.js (v20 or higher)

**macOS:**
```bash
# Using Homebrew
brew install node@20

# Or using nvm (recommended)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
nvm install 20
nvm use 20
```

**Verify installation:**
```bash
node --version  # Should be v20.x.x or higher
npm --version
```

### 3. API Keys

You'll need at least one of the following:
- **Anthropic API Key** (Claude) - [Get it here](https://console.anthropic.com/)
- **OpenAI API Key** (GPT) - [Get it here](https://platform.openai.com/api-keys)
- **Google Gemini API Key** - [Get it here](https://makersuite.google.com/app/apikey)

### 4. Supabase Account (for authentication)

1. Create a free account at [Supabase](https://supabase.com)
2. Create a new project
3. Get your project URL and anon key from: Project Settings → API

## Setup Steps

### Step 1: Clone the Repository

If you haven't already:
```bash
git clone <repository-url>
cd perspective
```

### Step 2: Configure Environment Variables

1. Copy the example environment file:
```bash
cp docker/.env.example docker/.env
```

2. Edit `docker/.env` and add your API keys:
```bash
# Required: At least one AI provider key
ANTHROPIC_API_KEY=sk-ant-api03-...

# Required: Supabase credentials
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

### Step 3: Install Dependencies

Install dependencies for all packages:
```bash
# Install shared package first (required by other packages)
cd packages/shared
npm install

# Install UI dependencies
cd ../bytebot-ui
npm install

# Install Agent dependencies
cd ../bytebot-agent
npm install

# Return to project root
cd ../..
```

### Step 4: Set Up Database

The database will be automatically set up when you start the services, but if you need to run migrations manually:

```bash
cd packages/bytebot-agent
npm run prisma:dev
```

## Running the Project

You have two options for running the project locally:

### Option 1: Full Docker Setup (Recommended for first-time setup)

This runs everything in Docker containers:

```bash
cd docker
docker compose -f docker-compose.yml up -d
```

**Access the application:**
- UI: http://localhost:19992
- Desktop VNC: http://localhost:19990
- Agent API: http://localhost:19991
- PostgreSQL: localhost:15432

**View logs:**
```bash
docker compose -f docker-compose.yml logs -f
```

**Stop services:**
```bash
docker compose -f docker-compose.yml down
```

### Option 2: Development Mode (Recommended for active development)

This runs only Desktop and PostgreSQL in Docker, while UI and Agent run locally for easier debugging:

**Terminal 1: Start Docker services (Desktop + PostgreSQL)**
```bash
cd docker
docker compose -f docker-compose.development.yml up -d
```

**Terminal 2: Start the Agent**
```bash
cd packages/bytebot-agent

# Set environment variables
export DATABASE_URL=postgresql://postgres:postgres@localhost:15432/bytebotdb
export BYTEBOT_DESKTOP_BASE_URL=http://localhost:19990
export ANTHROPIC_API_KEY=your-key-here

# Run database migrations
npm run prisma:dev

# Start the agent
npm run start:dev
```

**Terminal 3: Start the UI**
```bash
cd packages/bytebot-ui

# Set environment variables
export BYTEBOT_AGENT_BASE_URL=http://localhost:19991
export BYTEBOT_DESKTOP_VNC_URL=http://localhost:19990/websockify
export NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
export NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-key

# Start the UI
npm run dev
```

**Access the application:**
- UI: http://localhost:9992 (or the port shown in terminal)
- Desktop VNC: http://localhost:19990
- Agent API: http://localhost:9991

## Troubleshooting

### Docker Issues

**Ports already in use:**
```bash
# Check what's using the ports
lsof -i :19990
lsof -i :19991
lsof -i :19992
lsof -i :15432

# Stop conflicting services or change ports in docker-compose.yml
```

**Docker containers won't start:**
```bash
# Check Docker is running
docker ps

# View detailed logs
docker compose -f docker/docker-compose.yml logs

# Rebuild containers
docker compose -f docker/docker-compose.yml build --no-cache
```

### Database Issues

**Connection refused:**
- Ensure PostgreSQL container is running: `docker ps | grep postgres`
- Check database URL matches the container name: `postgres` (not `localhost` when connecting from Docker)

**Migration errors:**
```bash
cd packages/bytebot-agent
npm run prisma:dev
```

### Node.js Issues

**Module not found errors:**
- Ensure you've installed dependencies in all packages
- Build the shared package first: `cd packages/shared && npm run build`

**Port conflicts:**
- Change ports in `docker-compose.yml` or stop conflicting services

### Environment Variables

**Variables not loading:**
- Ensure `.env` file is in the `docker/` directory
- For development mode, export variables in your terminal or use a `.env` file in each package directory

## Project Structure

```
perspective/
├── docker/                    # Docker compose files
│   ├── docker-compose.yml     # Full Docker setup
│   ├── docker-compose.development.yml  # Dev mode (Desktop + Postgres only)
│   └── .env                   # Environment variables (create from .env.example)
├── packages/
│   ├── bytebot-ui/            # Next.js frontend
│   ├── bytebot-agent/         # NestJS backend
│   ├── bytebotd/              # Desktop environment
│   └── shared/                # Shared types and utilities
└── LOCAL_SETUP.md             # This file
```

## Next Steps

1. **Access the UI**: Open http://localhost:19992 (or 9992 in dev mode)
2. **Sign in**: Use your Supabase authentication
3. **Create a task**: Try creating your first AI agent task
4. **Monitor**: Watch the desktop stream and agent activity in real-time

## Additional Resources

- [Main README](./README.md) - Project overview and deployment
- [API Documentation](./docs/api-reference/) - API reference
- [Architecture Guide](./docs/core-concepts/architecture.mdx) - System architecture

## Getting Help

If you encounter issues:
1. Check the logs: `docker compose logs -f`
2. Verify all prerequisites are installed
3. Ensure environment variables are set correctly
4. Check that ports are not in use by other services
