#!/usr/bin/env node
"use strict";

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");

// --- ANSI colors ---
const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m",
  blue: "\x1b[34m", magenta: "\x1b[35m", cyan: "\x1b[36m", white: "\x1b[37m",
};
const c = (color, text) => `${C[color]}${text}${C.reset}`;

// --- Paths ---
const STATUS_FILE = path.join(__dirname, ".moondrop-status.json");
const MP = "mp";

// --- Helpers ---
function mp(args) {
  try {
    const out = execSync(`${MP} ${args}`, { encoding: "utf8", timeout: 30000, stdio: ["pipe", "pipe", "pipe"] });
    return JSON.parse(out);
  } catch (e) {
    const stderr = e.stderr ? e.stderr.toString().trim() : "";
    const stdout = e.stdout ? e.stdout.toString().trim() : "";
    throw new Error(stderr || stdout || e.message);
  }
}

function readCSV(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const lines = fs.readFileSync(abs, "utf8").trim().split("\n");
  const header = lines[0].toLowerCase().split(",").map(h => h.trim());
  const addrIdx = header.indexOf("address");
  const amtIdx = header.indexOf("amount");
  if (addrIdx === -1 || amtIdx === -1) throw new Error("CSV must have 'address' and 'amount' columns");
  return lines.slice(1).filter(l => l.trim()).map((line, i) => {
    const cols = line.split(",").map(c => c.trim());
    const amount = parseFloat(cols[amtIdx]);
    if (isNaN(amount) || amount <= 0) throw new Error(`Invalid amount on row ${i + 2}: "${cols[amtIdx]}"`);
    return { address: cols[addrIdx], amount };
  });
}

function progressBar(current, total, width = 30) {
  const pct = Math.round((current / total) * 100);
  const filled = Math.round((current / total) * width);
  const bar = "\u2588".repeat(filled) + "\u2591".repeat(width - filled);
  process.stdout.write(`\r  ${c("cyan", bar)} ${c("bold", `${pct}%`)} (${current}/${total})`);
  if (current === total) process.stdout.write("\n");
}

function confirm(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, ans => { rl.close(); resolve(ans.trim().toLowerCase()); });
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function banner() {
  console.log(c("magenta", C.bold + "\n  MoonDrop" + C.reset + c("dim", " - bulk token airdrop via MoonPay CLI\n")));
}

function resolveToken(query, chain) {
  console.log(c("dim", `  Resolving token "${query}" on ${chain}...`));
  const res = mp(`token search --query ${query} --chain ${chain} --json`);
  const tokens = Array.isArray(res) ? res : (res.tokens || res.data || []);
  if (!tokens.length) throw new Error(`Token "${query}" not found on ${chain}`);
  const match = tokens.find(t => (t.symbol || "").toUpperCase() === query.toUpperCase()) || tokens[0];
  console.log(c("green", `  Found: ${match.symbol || match.name} (${match.address || match.contractAddress || "native"})`));
  return match;
}

function checkBalance(wallet, chain) {
  console.log(c("dim", `  Checking balances for wallet "${wallet}" on ${chain}...`));
  return mp(`token balance list --wallet ${wallet} --chain ${chain} --json`);
}

// --- Commands ---
async function cmdPreview(args) {
  banner();
  const { file, wallet, token, chain = "solana" } = args;
  if (!file || !wallet || !token) return console.log(c("red", "  Usage: node index.js preview --file <csv> --wallet <name> --token <symbol>"));
  const recipients = readCSV(file);
  const total = recipients.reduce((s, r) => s + r.amount, 0);
  resolveToken(token, chain);
  const balances = checkBalance(wallet, chain);
  console.log(c("bold", "\n  Airdrop Preview"));
  console.log(c("dim", "  " + "-".repeat(50)));
  console.log(`  Token:      ${c("cyan", token)}`);
  console.log(`  Chain:      ${c("cyan", chain)}`);
  console.log(`  Wallet:     ${c("cyan", wallet)}`);
  console.log(`  Recipients: ${c("yellow", String(recipients.length))}`);
  console.log(`  Total:      ${c("yellow", total.toString())} ${token}`);
  console.log(c("dim", "  " + "-".repeat(50)));
  recipients.forEach((r, i) => {
    const short = r.address.slice(0, 6) + "..." + r.address.slice(-4);
    console.log(`  ${c("dim", String(i + 1).padStart(3))}  ${short}  ${c("yellow", String(r.amount))} ${token}`);
  });
  console.log(c("dim", "\n  Wallet balances:"));
  const bal = Array.isArray(balances) ? balances : (balances.balances || balances.data || [balances]);
  bal.forEach(b => {
    const sym = b.symbol || b.token || "???";
    const amt = b.balance || b.amount || b.value || 0;
    console.log(`    ${c("cyan", sym.padEnd(10))} ${amt}`);
  });
  console.log();
}

async function cmdDrop(args) {
  banner();
  const { file, wallet, token, chain = "solana" } = args;
  if (!file || !wallet || !token) return console.log(c("red", "  Usage: node index.js drop --file <csv> --wallet <name> --token <symbol> --chain <chain>"));
  const recipients = readCSV(file);
  const total = recipients.reduce((s, r) => s + r.amount, 0);
  const tokenInfo = resolveToken(token, chain);
  const tokenAddr = tokenInfo.address || tokenInfo.contractAddress || token;
  checkBalance(wallet, chain);
  console.log(c("bold", `\n  Ready to airdrop ${c("yellow", total.toString())} ${token} to ${c("yellow", String(recipients.length))} wallets\n`));
  const answer = await confirm(c("magenta", "  Confirm airdrop? (yes/no): "));
  if (answer !== "yes" && answer !== "y") return console.log(c("yellow", "\n  Airdrop cancelled.\n"));
  console.log();
  const results = [];
  const startTime = Date.now();
  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    const short = r.address.slice(0, 6) + "..." + r.address.slice(-4);
    progressBar(i, recipients.length);
    try {
      const res = mp(`token transfer --wallet ${wallet} --chain ${chain} --to ${r.address} --token ${tokenAddr} --amount ${r.amount} --json`);
      const txHash = res.hash || res.transactionHash || res.txHash || res.signature || "ok";
      results.push({ address: r.address, amount: r.amount, status: "success", tx: txHash });
      process.stdout.write(`\r  ${c("green", "\u2714")} ${short}  ${r.amount} ${token}  ${c("dim", txHash.slice(0, 12) + "...")}\n`);
    } catch (e) {
      results.push({ address: r.address, amount: r.amount, status: "failed", error: e.message });
      process.stdout.write(`\r  ${c("red", "\u2718")} ${short}  ${r.amount} ${token}  ${c("red", e.message.slice(0, 50))}\n`);
    }
    // Rate limit: 500ms between transfers
    if (i < recipients.length - 1) await sleep(500);
  }
  progressBar(recipients.length, recipients.length);
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const succeeded = results.filter(r => r.status === "success").length;
  const failed = results.filter(r => r.status === "failed").length;
  console.log(c("bold", `\n  Airdrop complete in ${elapsed}s`));
  console.log(`  ${c("green", "\u2714 " + succeeded + " succeeded")}  ${failed > 0 ? c("red", "\u2718 " + failed + " failed") : c("dim", "0 failed")}\n`);
  // Save status
  const status = { timestamp: new Date().toISOString(), token, chain, wallet, total, recipients: results, succeeded, failed, elapsed };
  fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2));
  console.log(c("dim", `  Results saved. Run ${c("cyan", "node index.js status")} to review.\n`));
}

function cmdStatus() {
  banner();
  if (!fs.existsSync(STATUS_FILE)) return console.log(c("yellow", "  No airdrop history found. Run a drop first.\n"));
  const status = JSON.parse(fs.readFileSync(STATUS_FILE, "utf8"));
  console.log(c("bold", "  Last Airdrop"));
  console.log(c("dim", "  " + "-".repeat(50)));
  console.log(`  Date:       ${c("cyan", status.timestamp)}`);
  console.log(`  Token:      ${c("cyan", status.token)} on ${c("cyan", status.chain)}`);
  console.log(`  Wallet:     ${c("cyan", status.wallet)}`);
  console.log(`  Total sent: ${c("yellow", String(status.total))}`);
  console.log(`  Succeeded:  ${c("green", String(status.succeeded))}`);
  console.log(`  Failed:     ${status.failed > 0 ? c("red", String(status.failed)) : c("dim", "0")}`);
  console.log(`  Duration:   ${c("dim", status.elapsed + "s")}`);
  console.log(c("dim", "  " + "-".repeat(50)));
  status.recipients.forEach((r, i) => {
    const short = r.address.slice(0, 6) + "..." + r.address.slice(-4);
    const icon = r.status === "success" ? c("green", "\u2714") : c("red", "\u2718");
    const detail = r.status === "success" ? c("dim", (r.tx || "").slice(0, 16) + "...") : c("red", (r.error || "").slice(0, 40));
    console.log(`  ${icon} ${String(i + 1).padStart(3)}  ${short}  ${String(r.amount).padEnd(8)} ${detail}`);
  });
  console.log();
}

// --- Arg parsing ---
function parseArgs(argv) {
  const args = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const key = argv[i].slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      args[key] = val;
    } else {
      positional.push(argv[i]);
    }
  }
  args._cmd = positional[0];
  return args;
}

// --- Main ---
async function main() {
  const args = parseArgs(process.argv.slice(2));
  switch (args._cmd) {
    case "drop":    return cmdDrop(args);
    case "preview": return cmdPreview(args);
    case "status":  return cmdStatus();
    default:
      banner();
      console.log("  Commands:");
      console.log(`    ${c("cyan", "drop")}     Airdrop tokens to CSV recipients`);
      console.log(`    ${c("cyan", "preview")}  Preview airdrop without sending`);
      console.log(`    ${c("cyan", "status")}   Show last airdrop results`);
      console.log(`\n  Example:`);
      console.log(c("dim", "    node index.js drop --file sample.csv --wallet main --token USDC --chain solana\n"));
  }
}

main().catch(e => { console.error(c("red", `\n  Error: ${e.message}\n`)); process.exit(1); });
