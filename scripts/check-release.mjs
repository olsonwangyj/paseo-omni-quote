import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
let failures = 0;

function fail(message) {
  console.error(`[FAIL] ${message}`);
  failures += 1;
}

function ok(message) {
  console.log(`[PASS] ${message}`);
}

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

// 1. Ensure tsconfig.json never enables DOM lib
const tsconfig = JSON.parse(fs.readFileSync(path.join(root, "tsconfig.json"), "utf8"));
const libs = (tsconfig.compilerOptions?.lib ?? []).map((item) => String(item).toLowerCase());
if (libs.some((item) => item === "dom" || item.startsWith("dom."))) {
  fail("tsconfig.json must not include DOM in compilerOptions.lib");
} else {
  ok("tsconfig.json has no DOM lib");
}

// 2. Cross-platform DOM/HTML leak audit outside client/web.ts
const domPattern =
  /document\.|window\.|localStorage|navigator\.|<(div|span|p|a|button|input|textarea|select|option|form|label|img|svg|path|canvas|video|audio|ul|ol|li|h[1-6]|table|thead|tbody|tr|td|th|section|article|header|footer|main|nav|aside|pre|code|strong|em|br|hr)[ />]|<\/[a-z]+>|className=|onClick=|reference\s+lib="dom"/;

const auditTargets = [
  ...walk(path.join(root, "client")).filter((file) => path.basename(file) !== "web.ts"),
  ...walk(path.join(root, "shared")),
  path.join(root, "index.client.tsx"),
  path.join(root, "index.server.ts"),
];

const leaks = [];
for (const file of auditTargets) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    if (domPattern.test(line)) {
      leaks.push(`${path.relative(root, file)}:${index + 1}: ${line.trim()}`);
    }
  });
}
if (leaks.length > 0) {
  fail(`DOM/HTML leaks found outside client/web.ts:\n  ${leaks.join("\n  ")}`);
} else {
  ok(`Cross-platform isolation audit passed (${auditTargets.length} files checked)`);
}

// 2b. Hermes regex compatibility audit (lookbehind throws SyntaxError at parse time on iOS/Android)
const hermesTargets = [
  ...walk(path.join(root, "client")),
  ...walk(path.join(root, "shared")),
  path.join(root, "index.client.tsx"),
];
const lookbehindHits = [];
for (const file of hermesTargets) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (/\(\?<[=!]/.test(line)) {
      lookbehindHits.push(`${path.relative(root, file)}:${index + 1}: ${trimmed}`);
    }
  });
}
if (lookbehindHits.length > 0) {
  fail(`Hermes-incompatible regex lookbehind found:\n  ${lookbehindHits.join("\n  ")}`);
} else {
  ok(`Hermes regex compatibility audit passed (${hermesTargets.length} files checked)`);
}

// 3. Manifest & asset verification
const manifest = JSON.parse(fs.readFileSync(path.join(root, "paseo-plugin.json"), "utf8"));
if (manifest.id !== "omni-quote") fail(`Expected manifest.id "omni-quote", got "${manifest.id}"`);
if (!manifest.name) fail("Manifest name is missing");
if (!manifest.requirements?.paseo) fail("Manifest requirements.paseo is missing");
if (manifest.icon) {
  const iconPath = path.join(root, manifest.icon);
  if (!fs.existsSync(iconPath)) fail(`Manifest icon not found: ${manifest.icon}`);
  else ok(`Manifest icon exists (${manifest.icon})`);
}
const SUPPORTED_MEDIA_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".mp4",
  ".webm",
]);

function checkMediaList(list, label) {
  let count = 0;
  for (const mediaPath of list ?? []) {
    if (typeof mediaPath !== "string" || !mediaPath.trim()) {
      fail(`${label} contains an empty media entry`);
      continue;
    }
    const cleanPath = mediaPath.split(/[?#]/)[0] ?? mediaPath;
    const ext = path.extname(cleanPath).toLowerCase();
    if (!SUPPORTED_MEDIA_EXTENSIONS.has(ext)) {
      fail(`${label} has unsupported media extension "${ext || "(none)"}": ${mediaPath}`);
      continue;
    }
    if (!mediaPath.startsWith("https://")) {
      if (!fs.existsSync(path.join(root, mediaPath))) {
        fail(`${label} file missing: ${mediaPath}`);
        continue;
      }
    }
    count += 1;
  }
  if (count > 0) {
    ok(`${label} verified (${count} ${count === 1 ? "asset" : "assets"})`);
  }
}

checkMediaList(manifest.media, "Manifest media");
for (const [locale, entry] of Object.entries(manifest.translations ?? {})) {
  if (entry && Array.isArray(entry.media)) {
    checkMediaList(entry.media, `Manifest translations.${locale}.media`);
  }
}

// 4. Paseo registry overview validator rules
const forbiddenOverview = /paseo plugin add|npm install|\bnpm i\b/i;
for (const fileName of ["OVERVIEW.md", "OVERVIEW.zh-CN.md"]) {
  const full = path.join(root, fileName);
  if (!fs.existsSync(full)) {
    fail(`Missing ${fileName}`);
    continue;
  }
  const text = fs.readFileSync(full, "utf8");
  const match = forbiddenOverview.exec(text);
  if (match) fail(`${fileName} contains forbidden command "${match[0]}"`);
  else ok(`${fileName} passes registry validator rules`);
}

// 5. Verify zero runtime dependencies in package.json
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  fail(`Expected zero runtime dependencies, found: ${Object.keys(pkg.dependencies).join(", ")}`);
} else {
  ok("Zero third-party runtime dependencies");
}

if (failures > 0) {
  process.exit(1);
}
console.log("All release checks passed.");
