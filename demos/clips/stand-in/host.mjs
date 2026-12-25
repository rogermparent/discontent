/*
 * The practice host the publish clip deploys to: enough of Cloudflare Pages'
 * API for the editor's Deploy button, its account check and the real
 * `wrangler pages deploy` to run start to finish on this machine. What is
 * uploaded is kept in memory and served back on a second port, so the clip
 * opens the very files that were sent. Nothing leaves the machine.
 */
import { createServer } from "node:http";

export const ACCOUNT = "0".repeat(32);
export const PROJECT = "sample-kitchen";

const isoNow = () => new Date().toISOString();

async function bodyOf(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export async function startHost({ apiPort, sitePort }) {
  const address = `http://localhost:${sitePort}`;
  const assets = new Map();
  let manifest = {};

  const project = {
    id: "sample",
    name: PROJECT,
    subdomain: `localhost:${sitePort}`,
    domains: [],
    production_branch: "main",
    deployment_configs: { production: {}, preview: {} },
  };
  const deployment = () => ({
    id: "11111111-0000-4000-8000-000000000000",
    url: address,
    environment: "production",
    project_name: PROJECT,
    created_on: isoNow(),
    aliases: [],
    latest_stage: { name: "deploy", status: "success", ended_on: isoNow() },
    stages: [],
  });

  const routes = [
    ["GET", /\/accounts$/, () => [{ id: ACCOUNT, name: "Practice account" }]],
    ["GET", /\/pages\/projects$/, () => [project]],
    ["GET", /\/pages\/projects\/[^/]+$/, () => project],
    [
      "GET",
      /\/upload-token$/,
      () => {
        /* wrangler reads when the token ends; nothing checks it. */
        const part = (value) =>
          Buffer.from(JSON.stringify(value)).toString("base64url");
        const exp = Math.floor(Date.now() / 1000) + 3600;
        return { jwt: `${part({ alg: "none" })}.${part({ exp })}.practice` };
      },
    ],
    [
      "POST",
      /\/pages\/assets\/check-missing$/,
      (body) => JSON.parse(body).hashes.filter((hash) => !assets.has(hash)),
    ],
    [
      "POST",
      /\/pages\/assets\/upload$/,
      (body) => {
        for (const { key, value, metadata } of JSON.parse(body)) {
          assets.set(key, {
            bytes: Buffer.from(value, "base64"),
            type: metadata.contentType,
          });
        }
        return null;
      },
    ],
    ["POST", /\/pages\/assets\/upsert-hashes$/, () => null],
    [
      "POST",
      /\/deployments$/,
      async (body, request) => {
        const form = await new Response(body, {
          headers: { "content-type": request.headers["content-type"] },
        }).formData();
        manifest = JSON.parse(form.get("manifest"));
        return deployment();
      },
    ],
    ["GET", /\/deployments\/[^/]+$/, deployment],
  ];

  const api = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const route = routes.find(
      ([method, path]) => method === request.method && path.test(pathname),
    );
    const body = await bodyOf(request);
    response.writeHead(route ? 200 : 404, {
      "content-type": "application/json",
    });
    if (!route) console.error(`practice host: ${request.method} ${pathname}?`);
    response.end(
      JSON.stringify({
        success: Boolean(route),
        errors: route ? [] : [{ code: 7003, message: "not in the stand-in" }],
        messages: [],
        result: route ? await route[2](body, request) : null,
      }),
    );
  });

  const site = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const path = decodeURIComponent(pathname).replace(/\/$/, "") || "/index";
    const found = [path, `${path}.html`, `${path}/index.html`].find(
      (name) => manifest[name],
    );
    const { bytes, type } = assets.get(manifest[found ?? "/404.html"]) ?? {};
    response.writeHead(found ? 200 : 404, {
      "content-type": type ?? "text/plain",
    });
    response.end(bytes ?? "Nothing has been published here yet.");
  });

  await Promise.all(
    [
      [api, apiPort],
      [site, sitePort],
    ].map(
      ([server, port]) =>
        new Promise((resolve) => server.listen(port, "127.0.0.1", resolve)),
    ),
  );
  return {
    address,
    files: () => Object.keys(manifest).length,
    close: () => {
      api.close();
      site.close();
    },
  };
}
