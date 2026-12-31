import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(resolve(root, file));
const { PNG } = createRequire(import.meta.url)("pngjs");
const dimensions = (buffer: Buffer) => [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];

describe("YZCode brand assets", () => {
  it("随包技能和命令使用运行时数据目录，保留插件清单和宿主 API 名称", () => {
    const packages = resolve(root, "apps/zcode-cli/packages");
    const stale: string[] = [];
    for (const pkg of readdirSync(packages)) {
      // 旧会话恢复插件的 .zcode 路径是迁移协议，不能替换成当前运行目录。
      if (
        (!pkg.endsWith("-plugin") && pkg !== "bundled-skills") ||
        pkg === "restore-legacy-sessions-plugin"
      )
        continue;
      const dir = resolve(packages, pkg);
      for (const sub of readdirSync(dir).filter((name) => ["skills", "commands"].includes(name))) {
        for (const file of readdirSync(resolve(dir, sub), { recursive: true, encoding: "utf8" })) {
          if (!file.endsWith(".md")) continue;
          const text = readFileSync(resolve(dir, sub, file), "utf8");
          if (/(?:^|[\s/`'"(])\.zcode(?=[/\\`'"])/m.test(text))
            stale.push([pkg, sub, file].join("/"));
        }
      }
    }
    expect(stale).toEqual([]);
  });
  it("Windows/macOS 应用、安装器与运行时引用统一资源", () => {
    const config = read("packages/desktop/electron-builder.config.js").toString("utf8");
    expect(config).toContain('icon: "build/icon.icns"');
    const defaults = read(".env.app").toString("utf8");
    expect(defaults).toMatch(/^APP_ICON=.+[.]ico$/im);
    expect(defaults).toMatch(/^APP_INSTALLER_ICON=.+[.]ico$/im);
    expect(config).toContain("icon: appConfig.APP_ICON");
    expect(config).not.toContain("build/icon_windows.png");
    expect(config).toContain("installerIcon: appConfig.APP_INSTALLER_ICON");
    for (const path of ["build/icon_installer.icns", "build/icon.png"])
      expect(config).toContain(path);
    for (const file of [
      "packages/ui/src/App.tsx",
      "packages/ui/src/components/mobile-ui/ZCodeAppLogo.tsx",
    ])
      expect(read(file).toString("utf8")).toContain("@/assets/yzcode-app.svg");
  });
  it("界面与静态页面使用同一用户提供的几何", () => {
    const source = read("public/logo/mark.svg").toString("utf8");
    const path = source.match(/\bd="([^"]+)"/)![1]!;
    for (const file of [
      "packages/ui/src/components/ui/ZCodeAboutLogo.tsx",
      "packages/ui/src/assets/Z.svg",
      "packages/ui/src/assets/yzcode-app.svg",
      "packages/ui/src/assets/highspeed/share-card.svg",
      "packages/ui/src/assets/highspeed/share-card-light.svg",
      "packages/desktop/src/renderer/index.html",
      "packages/desktop/src/main/aboutWindow.ts",
      "packages/ui/src/assets/cloud-content/weekend-plan-hero.html",
    ]) {
      const text = read(file).toString("utf8");
      expect(text).toContain(`d="${path}"`);
      expect(text).toContain("translate(60 60) scale(0.78) translate(-60 -60)");
      expect(text).toContain('viewBox="0 0 120 120"');
      expect(text).not.toContain("M134.4 0.130152");
    }
  });
  it("Windows ICO 每帧为对应尺寸的有效 PNG，副本一致", () => {
    const buffer = read("packages/desktop/build/icon.ico");
    expect(buffer.readUInt16LE(2)).toBe(1);
    const sizes = [];
    for (let i = 0; i < buffer.readUInt16LE(4); i++) {
      const at = 6 + i * 16;
      const size = buffer[at] || 256;
      const frame = buffer.subarray(
        buffer.readUInt32LE(at + 12),
        buffer.readUInt32LE(at + 12) + buffer.readUInt32LE(at + 8),
      );
      expect(dimensions(frame)).toEqual([size, size]);
      expect(PNG.sync.read(frame).width).toBe(size);
      sizes.push(size);
    }
    expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
    for (const file of [
      "public/logo/icons/icon.ico",
      "packages/desktop/build/icon_installer.ico",
      "packages/desktop/src/renderer/public/favicon.ico",
    ])
      expect(read(file)).toEqual(buffer);
  });
  it("macOS ICNS 长度与 Retina 帧有效，并包含透明安全边距", () => {
    const buffer = read("packages/desktop/build/icon.icns");
    expect(buffer.subarray(0, 4).toString()).toBe("icns");
    expect(buffer.readUInt32BE(4)).toBe(buffer.length);
    const frames = new Map<string, number>();
    for (let offset = 8; offset < buffer.length; ) {
      const type = buffer.subarray(offset, offset + 4).toString();
      const length = buffer.readUInt32BE(offset + 4);
      expect(length).toBeGreaterThan(8);
      const image = PNG.sync.read(buffer.subarray(offset + 8, offset + length));
      expect(image.width).toBe(image.height);
      frames.set(type, image.width);
      offset += length;
    }
    expect(Object.fromEntries(frames)).toEqual({
      icp4: 16,
      icp5: 32,
      icp6: 64,
      ic07: 128,
      ic08: 256,
      ic09: 512,
      ic10: 1024,
      ic11: 32,
      ic12: 64,
      ic13: 256,
      ic14: 512,
    });
    const image = PNG.sync.read(read("packages/desktop/build/icon.png"));
    expect(image.data[(512 * 1024 + 20) * 4 + 3]).toBe(0);
    expect(image.data[(512 * 1024 + 100) * 4 + 3]).toBeGreaterThan(200);
    expect(read("public/logo/icons/icon.icns")).toEqual(buffer);
    expect(read("packages/desktop/build/icon_installer.icns")).toEqual(buffer);
  });
  it("多尺寸 PNG 保持方形且确实包含高对比前景图形", () => {
    for (const size of [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512, 1024]) {
      const image = PNG.sync.read(read(`packages/desktop/build/icons/${size}x${size}.png`));
      expect([image.width, image.height]).toEqual([size, size]);
      let light = 0;
      let left = size;
      let right = -1;
      for (let i = 0; i < image.data.length; i += 4)
        if (image.data[i] > 100 && image.data[i + 3] > 200) {
          light++;
          const x = (i / 4) % size;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      expect(light).toBeGreaterThan(size * size * 0.05);
      // 用户要求约 80% 占比；源图最长边为 74.75%，小尺寸允许抗锯齿像素误差。
      expect(right - left + 1).toBeGreaterThanOrEqual(size * 0.7475 - 2);
      expect(right - left + 1).toBeLessThanOrEqual(size * 0.7475 + 2);
    }
    expect(dimensions(read("packages/desktop/build/dmg_background.png"))).toEqual([540, 380]);
    expect(dimensions(read("packages/desktop/build/dmg_background@2x.png"))).toEqual([1080, 760]);
  });
  it("macOS 标识相对可见底座保持相同比例", () => {
    const image = PNG.sync.read(read("packages/desktop/build/icon.png"));
    let left = image.width;
    let right = -1;
    for (let i = 0; i < image.data.length; i += 4)
      if (image.data[i] > 220 && image.data[i + 3] > 200) {
        const x = (i / 4) % image.width;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    expect((right - left + 1) / (1024 - 88 * 2)).toBeGreaterThan(0.74);
    expect((right - left + 1) / (1024 - 88 * 2)).toBeLessThan(0.76);
  });
});
