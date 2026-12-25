// Dependency-free PDF export of a check report.
//
// Builds a valid multi-page PDF (A4, Helvetica) from the same CheckResult
// shown on screen: scores, metrics, advanced SEO, checklist, every issue
// with evidence + fix steps, and heaviest resources. Text is wrapped and
// paginated here; content streams are Flate-compressed with node:zlib.

import { deflateSync } from "node:zlib";
import { formatBytes, type CheckResult } from "@/lib/engine";

type LineStyle = "title" | "h1" | "h2" | "body" | "small" | "bullet" | "gap";

interface PdfLine {
  text: string;
  style: LineStyle;
}

const STYLE: Record<LineStyle, { size: number; leading: number; bold: boolean; color: string }> = {
  title: { size: 20, leading: 26, bold: true, color: "0.04 0.08 0.14" },
  h1: { size: 14, leading: 20, bold: true, color: "0.04 0.08 0.14" },
  h2: { size: 11.5, leading: 16, bold: true, color: "0.11 0.44 0.88" },
  body: { size: 10, leading: 14.5, bold: false, color: "0.10 0.14 0.20" },
  small: { size: 8.5, leading: 12, bold: false, color: "0.34 0.41 0.50" },
  bullet: { size: 10, leading: 14.5, bold: false, color: "0.10 0.14 0.20" },
  gap: { size: 6, leading: 8, bold: false, color: "0 0 0" },
};

function sanitize(text: string): string {
  return text
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, "-")
    .replace(/×/g, "x")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/→/g, "->")
    .replace(/✓/g, "ok")
    .replace(/[^\x20-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wrap(text: string, maxChars: number): string[] {
  const words = sanitize(text).split(" ").filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    // Hard-split very long tokens (URLs) so they never overflow the page.
    const chunks = word.length > maxChars ? word.match(new RegExp(`.{1,${maxChars}}`, "g")) ?? [word] : [word];
    for (const chunk of chunks) {
      if (!current) current = chunk;
      else if (current.length + 1 + chunk.length <= maxChars) current += ` ${chunk}`;
      else {
        lines.push(current);
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function buildReportLines(result: CheckResult): PdfLine[] {
  const lines: PdfLine[] = [];
  const push = (style: LineStyle, text: string) => {
    const maxChars = style === "title" ? 42 : style === "h1" ? 62 : style === "small" ? 108 : 92;
    for (const wrapped of wrap(text, maxChars)) lines.push({ text: wrapped, style });
  };
  const gap = () => lines.push({ text: "", style: "gap" });

  const mobile = result.profiles.mobile;
  const desktop = result.profiles.desktop;
  const m = result.metrics;

  push("small", "SHIVITEQ SPEED & SEO CHECKER - OWN ENGINE REPORT");
  push("title", `Speed & SEO Report - ${hostOf(result.finalUrl)}`);
  push("body", `URL: ${result.finalUrl}`);
  push("body", `Checked: ${new Date(result.checkedAt).toUTCString()}`);
  gap();
  push("h1", "Scores (Shiviteq own engine, measured live)");
  push("body", `Mobile speed: ${mobile.speedScore}/100    Desktop speed: ${desktop.speedScore}/100    SEO: ${result.seoScore}/100`);
  push("small", "Scores are Shiviteq own-engine scores from live measurement, not Google scores. Modeled FCP/LCP/load times are estimates.");
  gap();
  push("h1", "Key metrics (mobile)");
  const metrics: [string, string][] = [
    ["Server response (TTFB)", `${m.ttfbMs} ms`],
    ["Page weight", `${formatBytes(m.totalWeightBytes)} (${m.requestCount} requests)`],
    ["HTML size", `${formatBytes(m.htmlBytes)}, compression: ${m.compression ?? "none"}`],
    ["HTTPS", m.https ? "Yes" : "No"],
    ["Render-blocking resources", String(m.renderBlockingCount)],
    ["Third-party domains", m.thirdPartyDomains.length ? m.thirdPartyDomains.join(", ") : "None"],
    ["Est. load / LCP / FCP (mobile)", `${(m.estLoadMs / 1000).toFixed(1)}s / ${m.estLcpMs !== null ? `${(m.estLcpMs / 1000).toFixed(1)}s` : "-"} / ${(m.estFcpMs / 1000).toFixed(1)}s (modeled)`],
    ["Desktop TTFB / page weight", `${desktop.metrics.ttfbMs} ms / ${formatBytes(desktop.metrics.totalWeightBytes)}`],
  ];
  for (const [label, value] of metrics) push("bullet", `- ${label}: ${value}`);
  gap();

  const seo = result.advancedSeo;
  if (seo) {
    push("h1", "Advanced SEO (own-engine analysis)");
    push("h2", "Keyword strength (on-page)");
    if (seo.keywords.length) {
      for (const keyword of seo.keywords) {
        const placed = [
          keyword.inTitle ? "title" : "",
          keyword.inH1 ? "H1" : "",
          keyword.inMetaDescription ? "meta" : "",
          keyword.inHeadings ? "headings" : "",
          keyword.inUrl ? "URL" : "",
          keyword.inImageAlt ? "alt" : "",
        ].filter(Boolean);
        push(
          "bullet",
          `- "${keyword.phrase}" - strength ${keyword.strength}/100, ${keyword.count} uses (${keyword.densityPercent}% density)${placed.length ? `, in ${placed.join(", ")}` : ""}`,
        );
      }
    } else {
      push("body", "Not enough visible text to measure keyword strength.");
    }
    push("small", "Keyword strength measures on-page placement and frequency only. It is not search volume and not a Google ranking.");
    gap();
    push("h2", "Content, links and structure");
    push("bullet", `- Content: ~${seo.content.wordCount} words, ${seo.content.paragraphCount} paragraphs, avg sentence ${seo.content.avgSentenceWords} words${seo.content.readingEase !== null ? `, reading ease ${seo.content.readingEase}/100` : ""}, text/HTML ${seo.content.textToHtmlPercent}%`);
    push("bullet", `- Headings: ${seo.content.headingCount} total, ${seo.content.h2Count} H2`);
    push("bullet", `- Links: ${seo.links.internal} internal (${seo.links.uniqueInternalTargets} unique targets), ${seo.links.external} external, ${seo.links.nofollow} nofollow, ${seo.links.genericAnchors} generic anchors`);
    if (seo.links.topInternalTargets.length) {
      push("bullet", `- Most-linked internal pages: ${seo.links.topInternalTargets.map((t) => `${t.url} (${t.count})`).join(", ")}`);
    }
    push("bullet", `- URL: ${seo.structure.urlLength} characters${seo.structure.urlHasParameters ? ", has query parameters" : ""}; canonical ${seo.structure.canonicalSelfReferencing === null ? "missing" : seo.structure.canonicalSelfReferencing ? "self-referencing" : "points elsewhere"}`);
    push("bullet", `- Structured data types: ${seo.structure.schemaTypes.length ? seo.structure.schemaTypes.join(", ") : "none found"}; hreflang tags: ${seo.structure.hreflangCount}; Open Graph complete: ${seo.structure.openGraphComplete ? "yes" : "no"}`);
    push("bullet", `- Google ranking: unavailable. ${seo.ranking.reason}`);
    gap();
  }

  push("h1", `SEO checklist (${result.seoChecks.filter((c) => c.status === "pass").length}/${result.seoChecks.length} passing)`);
  for (const check of result.seoChecks) {
    push("bullet", `- [${check.status.toUpperCase()}] ${check.label}: ${check.detail}`);
  }
  gap();

  const allIssues = [
    ...mobile.issues,
    ...result.issues.filter((issue) => issue.category === "seo"),
  ].sort((a, b) => b.impactPoints - a.impactPoints);
  push("h1", `Issues and fixes (${allIssues.length}, highest impact first)`);
  if (!allIssues.length) push("body", "No significant issues found - this page is in great shape.");
  allIssues.forEach((issue, index) => {
    gap();
    push("h2", `${index + 1}. [${issue.category.toUpperCase()}] ${issue.title} (${issue.impact} impact, -${issue.impactPoints} pts)`);
    push("body", "What we found:");
    for (const evidence of issue.evidence) push("bullet", `- ${evidence}`);
    push("body", `Why it matters: ${issue.why}`);
    push("body", "How to fix:");
    issue.fix.forEach((step, stepIndex) => push("bullet", `${stepIndex + 1}. ${step}`));
  });
  gap();

  if (mobile.resources.length) {
    push("h1", "Heaviest resources (mobile)");
    for (const resource of mobile.resources.slice(0, 15)) {
      push(
        "bullet",
        `- ${resource.bytes !== null ? formatBytes(resource.bytes) : "size unknown"} - ${resource.type}${resource.renderBlocking ? " - render-blocking" : ""}${resource.thirdParty ? " - third-party" : ""} - ${resource.url}`,
      );
    }
    gap();
  }

  push("small", "Report by Shiviteq - https://shiviteq.co.in - Shiviteq own measurement engine: live fetch, resource sizing, cache/compression/DOM and on-page SEO analysis. No third-party scoring API. Modeled times are estimates; response times vary with network distance.");
  return lines;
}

export function buildReportPdf(result: CheckResult): Buffer {
  const lines = buildReportLines(result);
  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 48;
  const top = pageHeight - margin;
  const bottom = margin + 18;

  // Paginate.
  const pages: PdfLine[][] = [];
  let page: PdfLine[] = [];
  let y = top;
  for (const line of lines) {
    const { leading } = STYLE[line.style];
    if (y - leading < bottom && page.length) {
      pages.push(page);
      page = [];
      y = top;
    }
    page.push(line);
    y -= leading;
  }
  if (page.length) pages.push(page);

  const objects: Buffer[] = [];
  const addObject = (body: string | Buffer): number => {
    objects.push(typeof body === "string" ? Buffer.from(body, "latin1") : body);
    return objects.length; // 1-based object number
  };

  // Reserve: 1 catalog, 2 pages, 3 font regular, 4 font bold.
  addObject("");
  addObject("");
  addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  const pageObjectNumbers: number[] = [];
  pages.forEach((pageLines, pageIndex) => {
    const commands: string[] = [];
    let cursorY = top;
    for (const line of pageLines) {
      const style = STYLE[line.style];
      cursorY -= style.leading;
      if (!line.text) continue;
      const indent = line.style === "bullet" ? 12 : 0;
      commands.push(
        `BT /${style.bold ? "F2" : "F1"} ${style.size} Tf ${style.color} rg ${margin + indent} ${cursorY.toFixed(1)} Td (${escapePdfText(sanitize(line.text))}) Tj ET`,
      );
    }
    commands.push(
      `BT /F1 8 Tf 0.34 0.41 0.50 rg ${margin} ${margin - 14} Td (Shiviteq Speed & SEO Checker - page ${pageIndex + 1} of ${pages.length}) Tj ET`,
    );
    const stream = deflateSync(Buffer.from(commands.join("\n"), "latin1"));
    const contentNumber = addObject(
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
        stream,
        Buffer.from("\nendstream", "latin1"),
      ]),
    );
    const pageNumber = addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNumber} 0 R >>`,
    );
    pageObjectNumbers.push(pageNumber);
  });

  objects[0] = Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1");
  objects[1] = Buffer.from(
    `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjectNumbers.length} >>`,
    "latin1",
  );

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets: number[] = [];
  let offset = chunks[0]!.length;
  objects.forEach((body, index) => {
    offsets.push(offset);
    const header = Buffer.from(`${index + 1} 0 obj\n`, "latin1");
    const footer = Buffer.from("\nendobj\n", "latin1");
    chunks.push(header, body, footer);
    offset += header.length + body.length + footer.length;
  });
  const xrefOffset = offset;
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((value) => `${String(value).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(xrefOffset),
    "%%EOF",
    "",
  ].join("\n");
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

export function reportPdfFilename(result: CheckResult): string {
  return `shiviteq-speed-seo-report-${hostOf(result.finalUrl)}.pdf`;
}
