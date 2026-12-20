import { test, expect } from "@playwright/test";
import { startFace } from "../src/face/server.ts";
import type { FaceState } from "../src/face/server.ts";

const mood = { valence: 0.3, arousal: 0.5, word: "curious", cause: "", at: 0 };
const base: FaceState = { activity: "awake", mood, energy: 0.8, doing: "reading", saying: null, nextWakeAt: null, dreams: [] };
const PORT = 47311;

test("shows awake, asleep and cannot think as visibly different states", async ({ page }, testInfo) => {
  const face = startFace(PORT);
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await expect(page.locator("body")).toHaveAttribute("data-activity", "asleep");
    await page.screenshot({ path: testInfo.outputPath("face-asleep.png") });
    face.update(base);
    await expect(page.locator("body")).toHaveAttribute("data-activity", "awake");
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("face-awake.png") });
    face.update({ ...base, saying: "I am here." });
    await expect(page.locator("#saying")).toHaveText("I am here.");
    await page.waitForTimeout(900);
    await page.screenshot({ path: testInfo.outputPath("face-awake-saying.png") });
    face.update({ ...base, activity: "cant-think", mood: { ...mood, valence: -0.6 } });
    await expect(page.locator("body")).toHaveAttribute("data-activity", "cant-think");
    await expect(page.locator("#status")).toHaveText("can't think");
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("face-cant-think.png") });
    face.update({ ...base, activity: "asleep", energy: 0.3 });
    await expect(page.locator("body")).toHaveAttribute("data-activity", "asleep");
  } finally {
    await face.close();
  }
});

test("reconnects after the server restarts", async ({ page }) => {
  let face = startFace(PORT);
  await page.goto(`http://127.0.0.1:${PORT}/`);
  face.update({ ...base, saying: "before" });
  await expect(page.locator("#saying")).toHaveText("before");
  await face.close();
  // state is kept visually while disconnected
  await expect(page.locator("#saying")).toHaveText("before");
  face = startFace(PORT);
  try {
    face.update({ ...base, saying: "after" });
    await expect(page.locator("#saying")).toHaveText("after", { timeout: 15_000 });
  } finally {
    await face.close();
  }
});

test("speech containing <img onerror> appears as literal text", async ({ page }) => {
  const face = startFace(PORT);
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`);
    const evil = `<img src=x onerror="window.pwned=1">`;
    face.update({ ...base, saying: evil, doing: evil });
    await expect(page.locator("#saying")).toHaveText(evil);
    await expect(page.locator("#doing")).toHaveText(evil);
    expect(await page.locator("img").count()).toBe(0);
    expect(await page.evaluate(() => (window as any).pwned)).toBeUndefined();
  } finally {
    await face.close();
  }
});

for (const [w, h] of [[800, 480], [1920, 1080]] as const) {
  test(`fits ${w}x${h} without scrolling`, async ({ page }) => {
    const face = startFace(PORT);
    try {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`http://127.0.0.1:${PORT}/`);
      face.update({ ...base, saying: "A fairly long line of speech that should wrap rather than overflow the screen, because it is long. ".repeat(2) });
      await expect(page.locator("#saying")).not.toHaveText("");
      const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight,
        cw: document.documentElement.clientWidth, ch: document.documentElement.clientHeight,
        canvas: [document.querySelector("canvas")!.width > 0, document.querySelector("canvas")!.getBoundingClientRect().width],
      }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.sh).toBeLessThanOrEqual(m.ch);
      expect(m.canvas[1]).toBe(w);
    } finally {
      await face.close();
    }
  });
}

test("dreaming shows memory fragments one at a time; asleep shows none", async ({ page }, testInfo) => {
  const face = startFace(PORT);
  try {
    await page.goto(`http://127.0.0.1:${PORT}/`);
    const evil = `<img src=x onerror="window.pwned=1">`;
    const dreams = ["the warm router hums", evil, "a cat called Miso"];
    face.update({ ...base, activity: "asleep", doing: "", dreams });
    await expect(page.locator("#dream")).toHaveText(dreams[0]!);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: testInfo.outputPath("face-dreaming.png") });
    await expect(page.locator("#dream")).toHaveText(evil, { timeout: 10_000 });
    expect(await page.locator("img").count()).toBe(0);
    expect(await page.evaluate(() => (window as any).pwned)).toBeUndefined();
    face.update({ ...base, activity: "asleep", doing: "", dreams: [] });
    await expect(page.locator("#dream")).toHaveText("", { timeout: 5_000 });
  } finally {
    await face.close();
  }
});
