export function extractSitemapLocations(xml, baseUrl) {
  const locations = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)]
    .map((match) => {
      try {
        return new URL(match[1], baseUrl).href;
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  return [...new Set(locations)];
}

export function parseRgb(color) {
  const values = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!values || values.length !== 3 || values.some((value) => !Number.isFinite(value))) {
    return null;
  }
  return values.map((value) => Math.min(255, Math.max(0, value)));
}

function linearChannel(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color) {
  const channels = parseRgb(color);
  if (!channels) return null;
  const [red, green, blue] = channels.map(linearChannel);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  if (first === null || second === null) return null;
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function recommendedTextColor(background) {
  const blackRatio = contrastRatio("rgb(0, 0, 0)", background);
  const whiteRatio = contrastRatio("rgb(255, 255, 255)", background);
  if (blackRatio === null || whiteRatio === null) return null;
  const color = blackRatio >= whiteRatio ? "#000000" : "#ffffff";
  const ratio = Math.max(blackRatio, whiteRatio);
  return { color, ratio, meetsAA: ratio >= 4.5 };
}

export function isAllowedWebUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
