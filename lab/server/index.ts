import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

export interface LabServer {
  origin: string;
  close: () => Promise<void>;
}

const pagesRoot = fileURLToPath(new URL("../pages/", import.meta.url));

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

export async function startLabServer(port = 0): Promise<LabServer> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/health") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }

    const pagePath = url.pathname === "/" ? "/canvas.html" : url.pathname;
    const safePath = normalize(pagePath).replace(/^(\.\.[/\\])+/, "");
    const filePath = join(pagesRoot, safePath);

    const relativePath = relative(pagesRoot, filePath);
    if (relativePath.startsWith("..") || relativePath === "" || relativePath.includes("..\\")) {
      response.writeHead(404);
      response.end("not found");
      return;
    }

    try {
      const body = await readFile(filePath);
      response.writeHead(200, {
        "cache-control": "no-store",
        "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream"
      });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("not found");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  return {
    origin: getOrigin(server),
    close: () => closeServer(server)
  };
}

function getOrigin(server: Server): string {
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Lab server did not expose a TCP address.");
  }
  return `http://127.0.0.1:${address.port}`;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}
