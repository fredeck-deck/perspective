import express from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import { createProxyServer } from "http-proxy";
import next from "next";
import { createServer } from "http";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = parseInt(process.env.PORT || "9992", 10);

// Backend URLs (optional for Cloud Run standalone mode)
const BYTEBOT_AGENT_BASE_URL = process.env.BYTEBOT_AGENT_BASE_URL;
const BYTEBOT_DESKTOP_VNC_URL = process.env.BYTEBOT_DESKTOP_VNC_URL;

// Check if running in Kubernetes
const isKubernetes = !!(process.env.KUBERNETES_SERVICE_HOST && process.env.KUBERNETES_SERVICE_PORT);

const app = next({ dev, hostname, port });

app
  .prepare()
  .then(() => {
    const handle = app.getRequestHandler();
    const nextUpgradeHandler = app.getUpgradeHandler();

    // Create a single proxy server that can target different destinations
    const vncProxy = createProxyServer({ changeOrigin: true, ws: true });

    const expressApp = express();
    const server = createServer(expressApp);

    // WebSocket proxy for Socket.IO connections to backend (only if agent URL is configured)
    const tasksProxy = BYTEBOT_AGENT_BASE_URL
      ? createProxyMiddleware({
          target: BYTEBOT_AGENT_BASE_URL,
          ws: true,
          pathRewrite: { "^/api/proxy/tasks": "/socket.io" },
        })
      : null;

    // Apply HTTP proxies only if configured
    if (tasksProxy) {
      expressApp.use("/api/proxy/tasks", tasksProxy);
    } else {
      expressApp.use("/api/proxy/tasks", (_req, res) => {
        res.status(503).json({ error: "Agent not configured" });
      });
    }

    // Dynamic VNC proxy - supports multiple desktops via query parameter
    expressApp.use("/api/proxy/websockify", (req, res) => {
      // Get target desktop from query parameter or use default
      const targetDesktop = req.query.target as string;
      
      let targetUrl: URL;
      if (targetDesktop && isKubernetes) {
        // In Kubernetes, target is a service name like "perspective-desktop-inst-xxx"
        targetUrl = new URL(`http://${targetDesktop}:9990/websockify`);
      } else if (BYTEBOT_DESKTOP_VNC_URL) {
        targetUrl = new URL(BYTEBOT_DESKTOP_VNC_URL);
      } else {
        res.status(503).json({ error: "Desktop VNC not configured" });
        return;
      }

      console.log(`Proxying websockify request to: ${targetUrl.href}`);
      req.url = targetUrl.pathname + (req.url?.replace(/^\/api\/proxy\/websockify(\?.*)?/, "") || "");
      vncProxy.web(req, res, {
        target: `${targetUrl.protocol}//${targetUrl.host}`,
      });
    });

    // Handle all other requests with Next.js
    expressApp.all("*", (req, res) => handle(req, res));

    // Properly upgrade WebSocket connections
    server.on("upgrade", (request, socket, head) => {
      const parsedUrl = new URL(request.url!, `http://${request.headers.host}`);
      const { pathname, searchParams } = parsedUrl;

      if (pathname.startsWith("/api/proxy/tasks") && tasksProxy) {
        return tasksProxy.upgrade(request, socket as any, head);
      }

      if (pathname.startsWith("/api/proxy/websockify")) {
        // Get target desktop from query parameter or use default
        const targetDesktop = searchParams.get("target");
        
        let targetUrl: URL;
        if (targetDesktop && isKubernetes) {
          // In Kubernetes, target is a service name like "perspective-desktop-inst-xxx"
          targetUrl = new URL(`http://${targetDesktop}:9990/websockify`);
        } else if (BYTEBOT_DESKTOP_VNC_URL) {
          targetUrl = new URL(BYTEBOT_DESKTOP_VNC_URL);
        } else {
          console.error("Desktop VNC not configured for websocket upgrade");
          socket.destroy();
          return;
        }

        request.url = targetUrl.pathname + (request.url?.replace(/^\/api\/proxy\/websockify(\?.*)?/, "") || "");
        console.log(`Proxying websockify upgrade to: ${targetUrl.protocol}//${targetUrl.host}${request.url}`);
        return vncProxy.ws(request, socket as any, head, {
          target: `${targetUrl.protocol}//${targetUrl.host}`,
        });
      }

      nextUpgradeHandler(request, socket, head);
    });

    server.listen(port, hostname, () => {
      console.log(`> Ready on http://${hostname}:${port}`);
      if (isKubernetes) {
        console.log("> Running in Kubernetes mode - dynamic desktop proxying enabled");
      }
    });
  })
  .catch((err) => {
    console.error("Server failed to start:", err);
    process.exit(1);
  });
