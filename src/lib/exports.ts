import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
} from "docx";
import JSZip from "jszip";
import type { ScanItem, SourceInput } from "../types/integrations";

type ExportFormat = "docx" | "html" | "site";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

function cleanHtmlFragment(markup: string) {
  const parsed = new DOMParser().parseFromString(markup, "text/html");
  const allowedElements = new Set([
    "A", "BLOCKQUOTE", "BR", "EM", "FIGCAPTION", "FIGURE", "H1", "H2",
    "H3", "IMG", "LI", "OL", "P", "SECTION", "STRONG", "TABLE", "TBODY",
    "TD", "TH", "THEAD", "TR", "UL",
  ]);
  const allowedAttributes = new Set([
    "alt", "aria-label", "colspan", "dir", "href", "lang", "rowspan", "src", "title",
  ]);
  const cleanChildren = (parent: Element) => {
    for (const child of [...parent.children]) {
      if (!allowedElements.has(child.tagName)) {
        child.replaceWith(document.createTextNode(child.textContent || ""));
        continue;
      }
      for (const attribute of [...child.attributes]) {
        if (!allowedAttributes.has(attribute.name.toLowerCase())) {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (attribute.name === "href" || attribute.name === "src") {
          if (
            attribute.name === "src" &&
            attribute.value.startsWith("data:") &&
            !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(attribute.value)
          ) {
            child.removeAttribute(attribute.name);
            continue;
          }
          try {
            const protocol = new URL(attribute.value, document.baseURI).protocol;
            const allowedProtocols = attribute.name === "href"
              ? ["http:", "https:", "mailto:"]
              : ["http:", "https:", "data:"];
            if (!allowedProtocols.includes(protocol)) {
              child.removeAttribute(attribute.name);
            }
          } catch {
            child.removeAttribute(attribute.name);
          }
        }
      }
      cleanChildren(child);
    }
  };
  cleanChildren(parsed.body);
  return parsed.body.innerHTML;
}

function htmlForItem(item: ScanItem) {
  const title = escapeHtml(`${item.sourceLabel}: ${item.location}`);
  if (item.type === "pdf") {
    return `<section aria-labelledby="item-${escapeHtml(item.id)}"><h2 id="item-${escapeHtml(item.id)}">${title}</h2>${cleanHtmlFragment(item.suggestion)}</section>`;
  }
  const label = item.type === "alt" ? "Suggested alternative text" : "Suggested color adjustment";
  return `<section><h2>${title}</h2><p><strong>${label}:</strong> ${escapeHtml(item.suggestion || "No suggestion entered.")}</p></section>`;
}

function buildHtml(items: ScanItem[]) {
  const sections = items.map(htmlForItem).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ADA remediation export</title>
</head>
<body>
  <main>
    <h1>Reviewed accessibility suggestions</h1>
    ${sections}
  </main>
</body>
</html>`;
}

function paragraphText(item: ScanItem) {
  if (item.type !== "pdf") return item.suggestion || "No suggestion entered.";
  return new DOMParser().parseFromString(item.suggestion, "text/html").body.textContent?.trim() || "";
}

function download(name: string, blob: Blob) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export async function downloadApprovedExport(
  format: ExportFormat,
  items: ScanItem[],
  sources: SourceInput[],
) {
  const approved = items.filter(
    (item) => item.status === "approved" && item.suggestion.trim().length > 0,
  );
  if (approved.length === 0) throw new Error("Approve at least one result before exporting.");

  if (format === "html") {
    download("ada-remediation.html", new Blob([buildHtml(approved)], { type: "text/html;charset=utf-8" }));
    return;
  }

  if (format === "site") {
    const archive = new JSZip();
    archive.file("index.html", buildHtml(approved));
    archive.file(
      "README.txt",
      "Reviewed accessibility suggestions are in index.html. Copy referenced media assets into the assets folder before publishing.",
    );
    archive.folder("assets");
    const blob = await archive.generateAsync({ type: "blob" });
    download("ada-remediation-site.zip", blob);
    return;
  }

  const children: Paragraph[] = [
    new Paragraph({ text: "Reviewed accessibility suggestions", heading: HeadingLevel.TITLE }),
  ];
  for (const item of approved) {
    const source = sources.find((candidate) => candidate.id === item.sourceId);
    children.push(new Paragraph({ text: source?.label || item.sourceLabel, heading: HeadingLevel.HEADING_1 }));
    children.push(new Paragraph({ text: `${item.type.toUpperCase()} · ${item.location}`, heading: HeadingLevel.HEADING_2 }));
    children.push(new Paragraph({ text: paragraphText(item) }));
  }
  const doc = new Document({ sections: [{ children }] });
  download("ada-remediation.docx", await Packer.toBlob(doc));
}
