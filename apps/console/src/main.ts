// Entry point: node --env-file=.env apps/console/dist/main.js
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { KpassPayer, PassportClient, WalletPayer, loadSpendLimits } from "@pawlr/buyer";
import { dolphinScreen, dolphinTransport, graphFromEnv, graphTransport, reppoClient, servTransport, type CostEntry } from "@pawlr/verifier";
import { createConsoleApp } from "./app.js";
import { SessionManager } from "./sessions.js";
import { ConsolePassport } from "./passport.js";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const sellerUrl = env("SELLER_URL", "https://pawlr.vercel.app");
const dataDir = env("CONSOLE_DATA_DIR", "data/console");
const payerKind = env("CONSOLE_PAYER", "wallet");
const adminPassword = env("ADMIN_PASSWORD");
if (!adminPassword) throw new Error("ADMIN_PASSWORD is required (review actions and the simulated failure switch)");
mkdirSync(dataDir, { recursive: true });

const key = env("BUYER_PRIVATE_KEY");
if (payerKind === "wallet" && !key) throw new Error("CONSOLE_PAYER=wallet needs BUYER_PRIVATE_KEY");
const limits = loadSpendLimits(process.env, "testnet");
const onCost = (c: CostEntry) => appendFileSync(join(dataDir, "costs.jsonl"), JSON.stringify(c) + "\n");
// Optional partners: each is used only when its key is set.
const dolphinModel = env("DOLPHIN_MODEL", "deepseek-ai/DeepSeek-V4.1-Flash");
const screen = env("DOLPHIN_API_KEY")
  ? dolphinScreen({ transport: dolphinTransport(env("DOLPHIN_API_KEY"), env("DOLPHIN_BASE_URL", "https://lighthouse.dphn.ai/run/text-v/v1")), model: dolphinModel })
  : undefined;
const reppo = env("REPPO_API_KEY") ? reppoClient(env("REPPO_API_KEY"), env("REPPO_BASE_URL", "https://eval.reppo.xyz/api/v1")) : undefined;
const mode = env("PAWLR_VERIFY_MODE", "demo") === "economy" ? "economy" : "demo";
// PAWLR_VERIFIER=graph: every tick is verified by the Prove graph (OpenServ Graph Sharding); local is the original pipeline.
const graph = graphFromEnv(process.env);
// Resolve graph (Graph Sharding): builds the dispute case when Prove stops a session.
const resolveId = env("PAWLR_RESOLVE_GRAPH_ID");
const resolve = resolveId.startsWith("gr_") ? { transport: graphTransport(env("SERV_API_KEY")), graphId: resolveId } : undefined;
// Promise, Control, Watch and Learn graphs (Graph Sharding); each is off unless its gr_ id is set.
const shard = (k: string) => { const id = env(`PAWLR_${k}_GRAPH_ID`); return id.startsWith("gr_") ? { transport: graphTransport(env("SERV_API_KEY")), graphId: id } : undefined; };
const promise = shard("PROMISE");
const control = shard("CONTROL");
const watch = shard("WATCH");
const learn = shard("LEARN");

// Kite Passport (on unless PASSPORT=off): the owner approves a spending session with a passkey and every run is held to it.
const passport =
  env("PASSPORT", "on") === "off"
    ? undefined
    : new ConsolePassport(new PassportClient({ bin: env("KPASS_BIN") || undefined }), join(dataDir, "passport"), {
        host: new URL(sellerUrl).host,
        pathPrefix: "/tick/",
        maxPerTx: env("PASSPORT_MAX_PER_TX", "0.001"),
        maxTotal: env("PASSPORT_MAX_TOTAL", "0.5"),
        ttlSeconds: Number(env("PASSPORT_TTL_SECONDS", String(7 * 24 * 3600))),
      });
// While a request is waiting for the owner's passkey, ask Kite every 15 s whether it was approved.
if (passport) setInterval(() => void passport.refresh().catch((e) => console.error("passport refresh:", e.message)), 15_000).unref();

const mgr = new SessionManager({
  sellerUrl,
  dataDir,
  payer: (conditions) => (payerKind === "kpass" ? new KpassPayer() : new WalletPayer({ privateKey: key, conditions })),
  payerLabel: payerKind,
  serv: servTransport(env("SERV_API_KEY")),
  verifier: { onCost, screen, mode, graph },
  reppo,
  resolve,
  promise,
  control,
  watch,
  learn,
  onCost,
  limits,
  adminPassword,
  maxStartsPerHour: Number(env("CONSOLE_MAX_STARTS_PER_HOUR", "30")),
  passport,
});

await mgr.sellerInfo();
// Read the seller's own settlement label (fetchSellerInfo keeps only payment fields).
const health = (await (await fetch(`${sellerUrl}/health`)).json()) as { settlement?: string; asset?: string };
const app = createConsoleApp(mgr, {
  sellerUrl,
  payerLabel: payerKind === "kpass" ? "Kite Passport (kpass)" : "Direct x402 wallet (EIP-3009 signatures)",
  settlement: String(health.settlement ?? "unknown"),
  assetSymbol: String(health.asset ?? "token"),
  explorer: "https://testnet.kitescan.ai/tx/",
  reppo: Boolean(reppo),
  dolphin: screen ? `${dolphinModel} (${mode} mode)` : null,
  graph: graph ? graph.graphId : null,
  resolveGraph: resolve ? resolve.graphId : null,
  shards: { promise: promise?.graphId ?? null, control: control?.graphId ?? null, watch: watch?.graphId ?? null, learn: learn?.graphId ?? null },
}, passport, adminPassword);
const port = Number(env("CONSOLE_PORT", "8820"));
serve({ fetch: app.fetch, port, hostname: env("CONSOLE_HOST", "127.0.0.1") }, (i) => console.log(`pawlr-console on :${i.port}/console (seller ${sellerUrl}, payer ${payerKind}, dolphin ${screen ? mode : "off"}, reppo ${reppo ? "on" : "off"}, verifier ${graph ? `graph ${graph.graphId}` : "local"}, resolve ${resolve ? resolve.graphId : "off"}, promise ${promise?.graphId ?? "off"}, control ${control?.graphId ?? "off"}, watch ${watch?.graphId ?? "off"}, learn ${learn?.graphId ?? "off"})`));
