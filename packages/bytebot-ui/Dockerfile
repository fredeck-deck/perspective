# Base image
FROM node:20-alpine

# Install docker CLI for spawning instances
RUN apk add --no-cache docker-cli docker-compose

# Declare build arguments
ARG BYTEBOT_AGENT_BASE_URL
ARG BYTEBOT_DESKTOP_VNC_URL

# Set environment variables for the build process
ENV BYTEBOT_AGENT_BASE_URL=${BYTEBOT_AGENT_BASE_URL}
ENV BYTEBOT_DESKTOP_VNC_URL=${BYTEBOT_DESKTOP_VNC_URL}

# Supabase public credentials (anon key is safe to expose - required at build time for Next.js)
ENV NEXT_PUBLIC_SUPABASE_URL=https://mvkhlnkuitaildduqtjm.supabase.co
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ZrvzEmRHnQOLwo5x0fWK4Q_x7hb3kAB

# Create app directory
WORKDIR /app

# Copy app source
COPY ./shared ./shared
COPY ./bytebot-ui/ ./bytebot-ui

# Install shared dependencies first
WORKDIR /app/shared
RUN npm install

WORKDIR /app/bytebot-ui

# Install dependencies
RUN npm install

RUN npm run build

# Run the application
CMD ["npm", "run", "start"] 


