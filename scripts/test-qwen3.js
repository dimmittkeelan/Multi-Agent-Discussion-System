#!/usr/bin/env node
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('dotenv').config();
/**
 * Test access to Groq's OpenAI-compatible chat endpoint.
 * Assumes an OpenAI-compatible API (e.g. Ollama, vLLM, llama.cpp server).
 */

const BASE_URL = process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1";
const MODEL = process.env.LLM_MODEL || "llama-3.1-8b-instant";

function joinUrl(path) {
  if (BASE_URL.endsWith("/v1") && path.startsWith("/v1/")) {
    return `${BASE_URL}${path.slice(3)}`;
  }

  if (BASE_URL.endsWith("/") && path.startsWith("/")) {
    return `${BASE_URL.slice(0, -1)}${path}`;
  }

  return `${BASE_URL}${path}`;
}

async function jsonFetch(path, options = {}) {
  const url = joinUrl(path);
  console.log(`→ ${options.method || "GET"} ${url}`);
  const authHeader = process.env.GROQ_API_KEY ? { Authorization: `Bearer ${process.env.GROQ_API_KEY}` } : {};
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...authHeader, ...options.headers },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body}`);
  }
  return res.json();
}

// 1. Health / connectivity check
async function checkHealth() {
  console.log("\n=== 1. Health check ===");
  try {
    const res = await fetch(BASE_URL, { signal: AbortSignal.timeout(5000) });
    console.log(`✓ Server responded (status ${res.status})`);
  } catch (err) {
    throw new Error(`Cannot reach server at ${BASE_URL}: ${err.message}`);
  }
}

// 2. List available models
async function listModels() {
  console.log("\n=== 2. List models ===");
  try {
    // Try OpenAI-compatible endpoint first
    const data = await jsonFetch("/v1/models");
    const names = (data.data || []).map((m) => m.id);
    console.log("Available models:", names.join(", ") || "(none)");
    return names;
  } catch {
    // Fallback: Ollama-style endpoint
    try {
      const data = await jsonFetch("/api/tags");
      const names = (data.models || []).map((m) => m.name);
      console.log("Available models (Ollama):", names.join(", ") || "(none)");
      return names;
    } catch (err) {
      console.log("⚠ Could not list models:", err.message);
      return [];
    }
  }
}

// 3. Send a test chat completion
async function testChat() {
  console.log("\n=== 3. Chat completion test ===");
  console.log(`Model: ${MODEL}`);

  // Try OpenAI-compatible endpoint
  try {
    const data = await jsonFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: "user", content: "What does the first chapter of Russell & Norvig's 'Artificial Intelligence: A Modern Approach' say about AI? Summarize the key points in a few paragraphs." }],
        max_tokens: 1024,
        temperature: 0.7,
      }),
    });

    const reply = data.choices?.[0]?.message?.content;
    console.log("✓ Response:", reply);
    return;
  } catch (err) {
    console.log("OpenAI endpoint failed, trying Ollama endpoint…", err.message);
  }

  // Fallback: Ollama /api/chat
  try {
    const data = await jsonFetch("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: "user", content: "What does the first chapter of Russell & Norvig's 'Artificial Intelligence: A Modern Approach' say about AI? Summarize the key points in a few paragraphs." }],
        stream: false,
      }),
    });

    const reply = data.message?.content;
    console.log("✓ Response:", reply);
  } catch (err) {
    throw new Error(`Chat completion failed: ${err.message}`);
  }
}

// Run all checks
(async () => {
  console.log(`Testing LLM access: ${BASE_URL}  model=${MODEL}`);
  try {
    await checkHealth();
    await listModels();
    await testChat();
    console.log("\n✅ All checks passed.");
  } catch (err) {
    console.error("\n❌ Test failed:", err.message);
    process.exit(1);
  }
})();
