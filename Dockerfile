# Dockerfile for Google Cloud Run deployment
FROM node:20-alpine

WORKDIR /app

# Disable Next.js telemetry
ENV NEXT_TELEMETRY_DISABLED=1

# Supabase public credentials (anon key is safe to expose)
ENV NEXT_PUBLIC_SUPABASE_URL=https://mvkhlnkuitaildduqtjm.supabase.co
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ZrvzEmRHnQOLwo5x0fWK4Q_x7hb3kAB

# Copy shared package
COPY packages/shared ./shared
WORKDIR /app/shared
RUN npm install

# Copy UI package
WORKDIR /app
COPY packages/bytebot-ui ./bytebot-ui
WORKDIR /app/bytebot-ui
RUN npm install

# Build (this also builds shared via the npm script)
RUN npm run build

# Production settings
ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080
CMD ["npm", "run", "start"]
