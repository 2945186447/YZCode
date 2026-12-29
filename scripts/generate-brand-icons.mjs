import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = await readFile(join(root, "public/logo/mark.svg"), "utf8");
const shape = source.match(/<g\b[\s\S]*<\/g>/)?.[0];
if (!shape || !source.includes('viewBox="0 0 120 120"'))
  throw new Error("Invalid YZCode mark source");
const require = createRequire(join(root, "packages/desktop/package.json"));
const { chromium } = require("playwright-core");
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512, 1024];
const files = new Map();
const put = (file, data) => files.set(file, typeof data === "string" ? Buffer.from(data) : data);
const mark = (attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120" fill="currentColor" aria-hidden="true" focusable="false" ${attributes}>${shape}</svg>`;
const appSvg = (mac) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="tile" x2="0" y2="1"><stop stop-color="#000000"/><stop offset="1" stop-color="#151718"/></linearGradient></defs><g transform="${mac ? "translate(88 88) scale(0.828125)" : "translate(0 0)"}"><rect width="1024" height="1024" rx="224" fill="url(#tile)"/><rect x="1" y="1" width="1022" height="1022" rx="223" fill="none" stroke="#ffffff" stroke-opacity="0.1" stroke-width="2"/><svg width="1024" height="1024" viewBox="0 0 120 120" color="#ffffff" fill="currentColor">${shape}</svg></g></svg>`;

const browser = await chromium.launch({
  ...(process.argv.find((arg) => arg.startsWith("--browser="))
    ? { executablePath: process.argv.find((arg) => arg.startsWith("--browser=")).slice(10) }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : process.platform === "darwin"
        ? { channel: "chrome" }
        : {}),
  headless: true,
});
const png = new Map();
try {
  const page = await browser.newPage();
  for (const [variant, svg] of [
    ["windows", appSvg(false)],
    ["mac", appSvg(true)],
    ["white", mark('color="#ffffff"')],
    ["black", mark('color="#171717"')],
  ]) {
    const images = await page.evaluate(
      async ({ svg, sizes }) => {
        const img = new Image();
        img.src = `data:image/svg+xml;base64,${btoa(svg)}`;
        await img.decode();
        return sizes.map((size) => {
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext("2d");
          context.drawImage(img, 0, 0, size, size);
          return [size, canvas.toDataURL("image/png").split(",")[1]];
        });
      },
      { svg, sizes },
    );
    png.set(variant, new Map(images.map(([size, data]) => [size, Buffer.from(data, "base64")])));
  }
  const dmg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="380" viewBox="0 0 540 380"><rect width="540" height="380" fill="#f4f5f7"/><svg x="154" y="38" width="48" height="48" viewBox="0 0 120 120" fill="#171717">${shape}</svg><text x="214" y="75" fill="#171717" font-family="Arial,sans-serif" font-size="34" font-weight="600">YZCode</text><path d="M220 212Q270 184 318 212M303 194L319 212L299 217" fill="none" stroke="#707070" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  for (const scale of [1, 2]) {
    const data = await page.evaluate(
      async ({ svg, scale }) => {
        const img = new Image();
        img.src = `data:image/svg+xml;base64,${btoa(svg)}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 540 * scale;
        canvas.height = 380 * scale;
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/png").split(",")[1];
      },
      { svg: dmg, scale },
    );
    put(
      `packages/desktop/build/dmg_background${scale === 2 ? "@2x" : ""}.png`,
      Buffer.from(data, "base64"),
    );
  }
} finally {
  await browser.close();
}

function ico() {
  const entries = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const directory = Buffer.alloc(6 + entries.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(entries.length, 4);
  let offset = directory.length;
  const chunks = entries.map((size, i) => {
    const image = png.get("windows").get(size);
    const at = 6 + i * 16;
    directory[at] = size === 256 ? 0 : size;
    directory[at + 1] = directory[at];
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(image.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += image.length;
    return image;
  });
  return Buffer.concat([directory, ...chunks]);
}
function icns() {
  const types = [
    ["icp4", 16],
    ["icp5", 32],
    ["icp6", 64],
    ["ic07", 128],
    ["ic08", 256],
    ["ic09", 512],
    ["ic10", 1024],
    ["ic11", 32],
    ["ic12", 64],
    ["ic13", 256],
    ["ic14", 512],
  ];
  const chunks = types.map(([type, size]) => {
    const image = png.get("mac").get(size);
    const header = Buffer.alloc(8);
    header.write(type);
    header.writeUInt32BE(image.length + 8, 4);
    return Buffer.concat([header, image]);
  });
  const header = Buffer.alloc(8);
  header.write("icns");
  header.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
}
for (const dir of ["public/logo/icons", "packages/desktop/build/icons"]) {
  for (const size of sizes) put(`${dir}/${size}x${size}.png`, png.get("windows").get(size));
}
const windowsIco = ico();
const macIcns = icns();
for (const dir of ["public/logo/icons", "packages/desktop/build"]) {
  put(`${dir}/icon.ico`, windowsIco);
  put(`${dir}/icon.icns`, macIcns);
}
put("packages/desktop/build/icon_windows.png", png.get("windows").get(1024));
put("packages/desktop/build/icon.png", png.get("mac").get(1024));
put("packages/desktop/build/icon_installer.png", png.get("mac").get(1024));
put("packages/desktop/build/icon_installer.ico", windowsIco);
put("packages/desktop/build/icon_installer.icns", macIcns);
put("public/icon_512@2x.png", png.get("mac").get(1024));
put("packages/desktop/src/renderer/public/favicon.ico", windowsIco);
for (const size of [16, 32, 48, 128])
  put(
    `packages/desktop/resources/chrome-extension/icons/icon${size}.png`,
    png.get("windows").get(size),
  );
for (const size of [16, 24, 32])
  put(
    `packages/desktop/resources/chrome-extension/icons/action${size}.png`,
    png.get("windows").get(size),
  );
put("packages/ui/src/assets/cli-icons/icon-glm.png", png.get("windows").get(256));
put("packages/ui/src/assets/cli-icons/icon-glm-for-light.png", png.get("black").get(256));
put("packages/ui/src/assets/cli-icons/icon-glm-for-dark.png", png.get("white").get(256));
put("packages/ui/src/assets/Z.svg", mark('color="#777777"'));
put("packages/ui/src/assets/yzcode-app.svg", appSvg(false));
for (const theme of ["light", "dark"]) {
  const light = theme === "light";
  put(
    `packages/ui/src/assets/highspeed/share-card${light ? "-light" : ""}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="230" height="96" viewBox="0 0 230 96"><rect width="230" height="96" rx="12" fill="${light ? "#ffffff" : "#151718"}"/><svg x="43" y="0" width="144" height="144" viewBox="0 0 120 120" fill="${light ? "#111111" : "#ffffff"}" opacity="${light ? "0.035" : "0.045"}">${shape}</svg></svg>`,
  );
}

const jsxShape = shape.replaceAll("fill-rule", "fillRule").replaceAll("clip-rule", "clipRule");
put(
  "packages/ui/src/components/ui/ZCodeAboutLogo.tsx",
  `// Generated from public/logo/mark.svg by scripts/generate-brand-icons.mjs.\nimport { cn } from "@/components/lib/utils.js";\n\nexport function ZCodeAboutLogo({ className, animated = false }: { className?: string; animated?: boolean }) {\n  return (\n    <svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120" fill="currentColor" className={cn("shrink-0 text-current", className)} aria-hidden="true" focusable="false">\n      {animated ? <animate attributeName="opacity" begin="3s" dur="1.8s" repeatCount="indefinite" values="1;0.4;1" /> : null}\n      ${jsxShape}\n    </svg>\n  );\n}\n\n/** Legacy name retained for callers; uses the same YZCode brand mark. */\nexport function ZCodeWordmarkLogo({ className }: { className?: string }) {\n  return <ZCodeAboutLogo className={className} />;\n}\n`,
);

for (const [file, className] of [
  ["packages/desktop/src/renderer/index.html", "startup-logo"],
  ["packages/desktop/src/main/aboutWindow.ts", "app-logo"],
  ["packages/ui/src/assets/cloud-content/weekend-plan-hero.html", ""],
]) {
  const existing = await readFile(join(root, file), "utf8");
  const pattern = /<svg\b[^>]*viewBox="0 0 (?:256 218|120 120)"[\s\S]*?<\/svg>/;
  if (!pattern.test(existing)) throw new Error(`Brand SVG target missing: ${file}`);
  put(
    file,
    existing
      .replace(pattern, mark(className ? `class="${className}"` : ""))
      .replace("<span>ZCODE</span>", "<span>YZCode</span>"),
  );
}

const check = process.argv.includes("--check");
const different = [];
for (const [file, content] of files) {
  const output = join(root, file);
  if (check) {
    const current = await readFile(output).catch(() => Buffer.alloc(0));
    if (file.endsWith(".tsx")) {
      const text = current.toString("utf8");
      const path = source.match(/\bd="([^"]+)"/)?.[1];
      if (
        !text.includes(`d="${path}"`) ||
        !text.includes('transform="translate(60 60) scale(0.78) translate(-60 -60)"')
      )
        different.push(file);
    } else if (!current.equals(content)) different.push(file);
  } else {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, content);
  }
}
if (different.length) throw new Error(`Outdated brand assets: ${different.join(", ")}`);
process.stdout.write(
  `${check ? "Checked" : "Generated"} ${files.size} YZCode assets from public/logo/mark.svg\n`,
);
