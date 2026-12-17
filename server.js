// A small job board: a JSON API and one page. Run with `npm start`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { findJob, loadJobs, searchJobs } from "./lib/jobs.js";
import { createSavedStore } from "./lib/saved.js";

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = 10_000;

/** An error with a status code and a message that is safe to show the client. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, "Request body is too large");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Request body must be JSON, like { \"jobId\": \"j1\" }");
  }
}

function decodePathPart(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, "Job id in the URL is not valid");
  }
}

/** The saved jobs as full job objects, in the order they were saved. */
async function savedJobs(store) {
  const jobs = await loadJobs();
  const ids = await store.list();
  // A job removed from jobs.json since it was saved is skipped, not shown broken.
  return ids.map((id) => findJob(jobs, id)).filter(Boolean);
}

/** `options.savedFile` lets tests use their own file instead of data/saved.json. */
export function createApp({ savedFile } = {}) {
  const saved = createSavedStore(savedFile);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/api/jobs") {
        const jobs = await loadJobs();
        return sendJson(res, 200, searchJobs(jobs, url.searchParams.get("q")));
      }

      if (url.pathname === "/api/saved") {
        if (req.method === "GET") return sendJson(res, 200, await savedJobs(saved));
        if (req.method === "POST") {
          const body = await readJsonBody(req);
          const jobId = body?.jobId;
          if (typeof jobId !== "string" || !jobId.trim()) throw new HttpError(400, "jobId is required");
          const job = findJob(await loadJobs(), jobId);
          if (!job) throw new HttpError(404, `No job with id "${jobId}"`);
          const added = await saved.add(jobId);
          return sendJson(res, added ? 201 : 200, job);
        }
        throw new HttpError(405, "Use GET or POST on /api/saved");
      }

      const savedMatch = url.pathname.match(/^\/api\/saved\/([^/]+)$/);
      if (savedMatch) {
        if (req.method !== "DELETE") throw new HttpError(405, "Use DELETE on /api/saved/:jobId");
        const jobId = decodePathPart(savedMatch[1]);
        if (!(await saved.remove(jobId))) throw new HttpError(404, `Job "${jobId}" is not in your saved jobs`);
        res.writeHead(204);
        return res.end();
      }

      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/app.js")) {
        const file = url.pathname === "/" ? "index.html" : "app.js";
        const type = file.endsWith(".html") ? "text/html" : "text/javascript";
        const body = await readFile(new URL(`./public/${file}`, import.meta.url));
        res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
        return res.end(body);
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      sendJson(res, 500, { error: "Something went wrong" });
    }
  });
}

// Started directly (npm start), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApp();
  server.on("error", (err) => {
    if (err.code !== "EADDRINUSE") throw err;
    console.error(`Port ${PORT} is already in use by another program.`);
    console.error(`Stop that program, or pick another port, e.g. in PowerShell: $env:PORT=3001; npm start`);
    process.exit(1);
  });
  server.listen(PORT, () => console.log(`Job board on http://localhost:${PORT}`));
}
