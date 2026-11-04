import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, preview } from "vite";

// Exercise Vite's real hashed chunks and preload error event, not dev imports.
process.env.VITE_API_BASE_URL = "https://api.chunk-recovery.test";
const outDir = await mkdtemp(join(tmpdir(), "capture-chunk-recovery-"));
await build({ build: { outDir, emptyOutDir: true } });
await preview({ build: { outDir }, preview: { host: "127.0.0.1", port: 4174, strictPort: true } });
