import puppeteer from "puppeteer-core";
const exe = process.env.HOME + "/.cache/puppeteer/chrome-headless-shell/linux-160.0.8195.19/chrome-headless-shell-linux64/chrome-headless-shell";
const browser = await puppeteer.launch({ executablePath: exe, args: ["--no-sandbox"] });
let failures = 0;
for (const width of [360, 390, 428]) {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("http://127.0.0.1:3219/", { waitUntil: "networkidle2", timeout: 60000 });
  // Open login panel + pricing
  await page.evaluate(() => {
    [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Log in"))?.click();
  });
  await new Promise((r) => setTimeout(r, 600));
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
    hasPricing: document.body.innerText.includes("₹99/month"),
    hasLifetime: /Lifetime/.test(document.body.innerText),
  }));
  const overflow = Math.max(metrics.scrollWidth, metrics.bodyScrollWidth) - metrics.innerWidth;
  console.log(width, JSON.stringify(metrics), "overflow", overflow, "errors", errors.slice(0,3));
  if (overflow > 0 || !metrics.hasPricing || metrics.hasLifetime) failures++;
  await page.screenshot({ path: `/tmp/checker-mobile-${width}.png`, fullPage: false });
  await page.evaluate(() => document.getElementById("pricing")?.scrollIntoView());
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `/tmp/checker-pricing-${width}.png` });
  const m2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(width, "pricing overflow", m2);
  if (m2 > 0) failures++;
  await page.close();
}
// Admin page mobile
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true });
await page.goto("http://127.0.0.1:3219/admin", { waitUntil: "networkidle2" });
const adminOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
console.log("admin 390 overflow", adminOverflow);
if (adminOverflow > 0) failures++;
await page.screenshot({ path: "/tmp/checker-admin-390.png" });
await browser.close();
console.log(failures ? `${failures} MOBILE FAILURES` : "MOBILE OK");
process.exit(failures ? 1 : 0);
