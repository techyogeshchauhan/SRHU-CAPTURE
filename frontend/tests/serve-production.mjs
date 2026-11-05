import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, preview } from "vite";

// Exercise Vite's real hashed chunks and preload error event, not dev imports.
process.env.VITE_API_BASE_URL = "https://api.chunk-recovery.test";
const outDir = await mkdtemp(join(tmpdir(), "capture-chunk-recovery-"));
const oldBuild = await build({
  plugins: [{ name: "previous-release-fixture", augmentChunkHash: () => "previous-release" }],
  build: { outDir, emptyOutDir: true },
});
const oldHtml = await readFile(join(outDir, "index.html"), "utf8");
const previousDashboard = oldBuild.output.find((chunk) => chunk.name === "TeacherDashboard").fileName;
// Keep the old release available, like an assets-first deployment should.
await build({ build: { outDir } });
await Promise.all(oldBuild.output.map((file) => access(join(outDir, file.fileName))));
await writeFile(join(outDir, "__previous-release.json"), JSON.stringify({ oldHtml, previousDashboard }));
await preview({ build: { outDir }, preview: { host: "127.0.0.1", port: 4174, strictPort: true } });
