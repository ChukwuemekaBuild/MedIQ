import crypto from "crypto";
import fs from "fs";
import path from "path";
import dns from "dns/promises";
import net from "net";
import type { EncryptedSecret } from "./types";

const DATA_DIR = path.resolve(process.cwd(), "data");
const SECRET_KEY_FILE = path.join(DATA_DIR, ".ai_secret.key");

let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;

  const envVal = process.env.AI_CONFIG_ENCRYPTION_KEY?.trim();
  if (envVal && envVal.length >= 16) {
    cachedMasterKey = crypto.createHash("sha256").update(envVal).digest();
    return cachedMasterKey;
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SECRET_KEY_FILE)) {
      const hex = fs.readFileSync(SECRET_KEY_FILE, "utf-8").trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        cachedMasterKey = Buffer.from(hex, "hex");
        return cachedMasterKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(SECRET_KEY_FILE, generated.toString("hex"), {
      encoding: "utf-8",
      mode: 0o600,
    });
    cachedMasterKey = generated;
    return cachedMasterKey;
  } catch {
    cachedMasterKey = crypto.randomBytes(32);
    return cachedMasterKey;
  }
}

export function maskSecret(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return "••••";
  return `••••${clean.slice(-4)}`;
}

export function redactSecretFromText(text: string, secret?: string | null): string {
  let out = String(text || "");
  if (secret && secret.trim().length >= 6 && secret !== "local") {
    out = out.split(secret.trim()).join("[REDACTED]");
  }
  out = out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED]")
    .replace(/gsk_[0-9A-Za-z]{16,}/g, "[REDACTED]")
    .replace(/sk-or-v1-[0-9A-Za-z]{16,}/g, "[REDACTED]")
    .replace(/nvapi-[0-9A-Za-z\-_]{16,}/g, "[REDACTED]")
    .replace(/key=[0-9A-Za-z\-_]{16,}/gi, "key=[REDACTED]");
  return out;
}

export function encryptSecret(plaintext: string): EncryptedSecret {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
    mask: maskSecret(plaintext),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptSecret(secret?: EncryptedSecret | null): string | null {
  if (!secret?.iv || !secret?.tag || !secret?.ciphertext) return null;
  try {
    const key = getMasterKey();
    const iv = Buffer.from(secret.iv, "base64");
    const tag = Buffer.from(secret.tag, "base64");
    const data = Buffer.from(secret.ciphertext, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === "::" || norm === "::1") return true;
  if (norm.startsWith("fe80:") || norm.startsWith("fe9") || norm.startsWith("fea") || norm.startsWith("feb")) {
    return true;
  }
  if (norm.startsWith("fc") || norm.startsWith("fd")) return true;
  if (norm.startsWith("ff")) return true;
  if (norm.startsWith("::ffff:")) {
    const v4 = norm.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateOrReservedIpv4(ip);
  if (ver === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
  "0.0.0.0",
  "::1",
]);

/**
 * Validates outbound cloud provider URLs (HTTPS-only, blocks private/loopback/metadata addresses).
 */
export async function validateSafeEndpointUrl(
  rawUrl: string,
  allowBuiltInHost?: string
): Promise<{ ok: boolean; normalizedUrl?: string; error?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, error: "Invalid endpoint URL format." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTPS endpoints are allowed for cloud AI providers." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Endpoint URLs must not contain embedded credentials." };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return { ok: false, error: "Private, loopback, or internal metadata endpoints are not allowed." };
  }

  const normalizedUrl = parsed.toString().replace(/\/+$/, "");
  if (allowBuiltInHost && hostname === allowBuiltInHost.toLowerCase()) {
    return { ok: true, normalizedUrl };
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      return { ok: false, error: "Endpoint resolves to a blocked private or reserved IP address." };
    }
    return { ok: true, normalizedUrl };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: "Could not resolve provider endpoint hostname." };
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        return { ok: false, error: "Endpoint resolves to a private, loopback, or reserved network address." };
      }
    }
    return { ok: true, normalizedUrl };
  } catch {
    return { ok: false, error: "Could not verify endpoint DNS resolution." };
  }
}

/**
 * Validates self-hosted Ollama URLs ONLY (allows localhost/127.0.0.1/LAN HTTP or HTTPS,
 * while still blocking cloud metadata endpoints and embedded credentials).
 */
export function validateOllamaUrl(
  rawUrl: string
): { ok: boolean; normalizedUrl?: string; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, error: "Invalid Ollama server URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Ollama URL must use http:// or https://." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Ollama URL must not contain embedded credentials." };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "169.254.169.254" || hostname === "metadata.google.internal" || hostname === "metadata") {
    return { ok: false, error: "Cloud metadata addresses are not allowed." };
  }
  return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/, "") };
}
