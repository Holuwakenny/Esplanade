import express from "express";
import path from "path";
import http from "http";
import fs from "fs";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Parse CLI arguments (--port 3000 --host 0.0.0.0)
const args = process.argv.slice(2);
let cliPort: number | null = null;
const portIdx = args.indexOf("--port");
if (portIdx !== -1 && args[portIdx + 1]) {
  const p = Number(args[portIdx + 1]);
  if (!isNaN(p)) cliPort = p;
}

const hostIdx = args.indexOf("--host");
const HOST = hostIdx !== -1 && args[hostIdx + 1] ? args[hostIdx + 1] : "0.0.0.0";

// In AI Studio Build, dev server must run on port 3000.
// Port 8080 is used by NGINX reverse-proxy in the container, so never bind to 8080.
const envPort = process.env.PORT ? Number(process.env.PORT) : null;
const PORT = cliPort || (envPort && envPort !== 8080 ? envPort : 3000);
const PYTHON_PORT = 5000;
const DATA_FILE = path.join(process.cwd(), "data_storage.json");

// Start Python Backend Process safely
let pythonProcess: ReturnType<typeof spawn> | null = null;

function startPythonBackend() {
  try {
    console.log("[Node Server] Spawning Python 3.10 backend server.py...");
    pythonProcess = spawn("python3", ["server.py"], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });

    pythonProcess.stdout?.on("data", (data) => {
      process.stdout.write(`[Python] ${data.toString()}`);
    });

    pythonProcess.stderr?.on("data", (data) => {
      process.stderr.write(`[Python Err] ${data.toString()}`);
    });

    pythonProcess.on("error", (err) => {
      console.warn("[Node Server] Python backend spawn warning:", err.message);
    });

    pythonProcess.on("exit", (code, signal) => {
      console.log(`[Node Server] Python backend exited (code ${code}, signal ${signal})`);
    });
  } catch (err: any) {
    console.warn("[Node Server] Could not launch Python process:", err?.message);
  }
}

startPythonBackend();

// Helper to read local data_storage.json as fallback
function readLocalData(): any {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, "utf-8");
      return JSON.parse(raw);
    } catch {
      // fallback
    }
  }
  return {};
}

function writeLocalData(data: any) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err: any) {
    console.error("[Node Server] Failed to write local data:", err?.message);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  // Proxy /api requests to Python backend with local Node fallback
  app.use("/api", (req, res) => {
    const targetPath = `/api${req.url}`;
    const headers: Record<string, string | string[] | undefined> = {
      ...req.headers,
      host: `127.0.0.1:${PYTHON_PORT}`,
    };

    let bodyData: string | null = null;
    if (req.body && Object.keys(req.body).length > 0) {
      bodyData = JSON.stringify(req.body);
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(bodyData).toString();
    }

    const options: http.RequestOptions = {
      hostname: "127.0.0.1",
      port: PYTHON_PORT,
      path: targetPath,
      method: req.method,
      headers,
      timeout: 3000,
    };

    const proxyReq = http.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    });

    proxyReq.on("error", () => {
      // Python proxy failed or not responding -> serve from Node directly
      if (res.headersSent) return;

      if (req.path === "/health") {
        return res.json({
          status: "ok",
          backend: "Node.js Express (Integrated Fallback)",
          timestamp: new Date().toISOString(),
        });
      }

      if (req.path === "/works" && req.method === "GET") {
        const data = readLocalData();
        return res.json({ data, summary: { total: 0 } });
      }

      if (req.path === "/sync-firestore" && req.method === "POST") {
        if (req.body && req.body.data) {
          writeLocalData(req.body.data);
          return res.json({ message: "Synchronized locally", status: "ok" });
        }
      }

      // Default fallback response
      res.status(200).json({ status: "ok", source: "express-fallback" });
    });

    if (bodyData !== null) {
      proxyReq.end(bodyData);
    } else {
      req.pipe(proxyReq, { end: true });
    }
  });

  const distPath = path.join(process.cwd(), "dist");
  const hasDist = fs.existsSync(path.join(distPath, "index.html"));
  const isProduction =
    process.env.NODE_ENV === "production" ||
    (hasDist && process.env.npm_lifecycle_event === "start");

  // Vite middleware for dev or Static files for prod
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[Node Server] Esplanade 6 App running on http://${HOST}:${PORT}`);
  });

  server.on("error", (err: any) => {
    console.error("[Node Server] Server error:", err);
  });
}

startServer().catch((err) => {
  console.error("[Node Server] Fatal Error during startup:", err);
});

// Cleanup python process on shutdown
process.on("SIGINT", () => {
  if (pythonProcess) {
    try {
      pythonProcess.kill();
    } catch {}
  }
  process.exit();
});

process.on("SIGTERM", () => {
  if (pythonProcess) {
    try {
      pythonProcess.kill();
    } catch {}
  }
  process.exit();
});
