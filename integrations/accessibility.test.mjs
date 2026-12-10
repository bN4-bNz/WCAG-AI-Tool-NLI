import test from "node:test";
import assert from "node:assert/strict";
import {
  contrastRatio,
  extractSitemapLocations,
  isAllowedWebUrl,
  recommendedTextColor,
} from "./accessibility.mjs";

test("contrast ratio matches the WCAG black and white reference", () => {
  assert.equal(contrastRatio("rgb(0, 0, 0)", "rgb(255, 255, 255)"), 21);
  assert.equal(contrastRatio("rgb(255, 255, 255)", "rgb(255, 255, 255)"), 1);
});

test("recommended foreground reaches 4.5:1 on neutral backgrounds", () => {
  for (const background of ["rgb(255, 255, 255)", "rgb(210, 210, 210)", "rgb(80, 80, 80)", "rgb(0, 0, 0)"]) {
    const suggestion = recommendedTextColor(background);
    assert.ok(suggestion);
    assert.ok(suggestion.ratio >= 4.5);
    assert.equal(suggestion.meetsAA, true);
  }
});

test("sitemap parsing resolves relative and removes duplicate locations", () => {
  const xml = "<urlset><url><loc>/course/1</loc></url><url><loc>https://site.test/course/1</loc></url></urlset>";
  assert.deepEqual(extractSitemapLocations(xml, "https://site.test/sitemap.xml"), ["https://site.test/course/1"]);
});

test("only HTTP and HTTPS URLs are accepted for browser crawling", () => {
  assert.equal(isAllowedWebUrl("https://site.test/course"), true);
  assert.equal(isAllowedWebUrl("http://127.0.0.1:1420/test-fixtures"), true);
  assert.equal(isAllowedWebUrl("file:///C:/test"), false);
  assert.equal(isAllowedWebUrl("javascript:alert(1)"), false);
});
