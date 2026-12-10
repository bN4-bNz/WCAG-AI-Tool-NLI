import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { isTauri } from "@tauri-apps/api/core";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  FileImage,
  FileText,
  FolderOpen,
  Globe2,
  Layers3,
  Link2,
  LockKeyhole,
  Menu,
  MousePointer2,
  Plus,
  ScanSearch,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import { Button } from "./components/ui/button";
import { Card, CardContent } from "./components/ui/card";

type SourceKind = "local" | "moodle" | "wordpress";
type ExportFormat = "docx" | "html" | "site";
type SourceInput = {
  id: string;
  kind: SourceKind;
  label: string;
  location: string;
  prompt: string;
  exports: ExportFormat[];
};
type Stage = "inputs" | "settings" | "scan" | "review" | "export" | "publish";

const stages: { id: Stage; label: string; icon: typeof Layers3 }[] = [
  { id: "inputs", label: "Inputs", icon: Layers3 },
  { id: "settings", label: "Settings", icon: Settings2 },
  { id: "scan", label: "Scan & remediate", icon: ScanSearch },
  { id: "review", label: "Review results", icon: ShieldCheck },
  { id: "export", label: "Export", icon: ArrowDownToLine },
  { id: "publish", label: "Apply changes", icon: WandSparkles },
];

const defaultPrompt =
  "Describe the meaningful visual information in this image. Be concise and use context from the surrounding content. Do not start with 'Image of'.";

function App() {
  const [activeStage, setActiveStage] = useState<Stage>("inputs");
  const [sources, setSources] = useState<SourceInput[]>([]);
  const [url, setUrl] = useState("");
  const [sourceKind, setSourceKind] = useState<"moodle" | "wordpress">("moodle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const addLocalSources = async () => {
    setError("");
    if (!isTauri()) {
      setError("Choose local folders from the installed desktop app.");
      return;
    }

    try {
      const selected = await open({
        directory: true,
        multiple: true,
        title: "Choose folders to review",
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      setSources((current) => [
        ...current,
        ...paths.map((path) => ({
          id: crypto.randomUUID(),
          kind: "local" as const,
          label: path.split(/[\\/]/).filter(Boolean).pop() || path,
          location: path,
          prompt: defaultPrompt,
          exports: ["docx", "html"] as ExportFormat[],
        })),
      ]);
      setNotice("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The folder picker could not be opened.",
      );
    }
  };

  const addWebsite = () => {
    setError("");
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      setError("Enter a complete website address, including https://.");
      return;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      setError("Only HTTP and HTTPS website addresses are supported.");
      return;
    }
    const alreadyAdded = sources.some(
      (source) =>
        source.kind !== "local" && source.location.replace(/\/$/, "") === url.trim().replace(/\/$/, ""),
    );
    if (alreadyAdded) {
      setError("That website is already in this session.");
      return;
    }
    setSources((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        kind: sourceKind,
        label: parsed.hostname,
        location: parsed.href,
        prompt: defaultPrompt,
        exports: ["docx", "html"] as ExportFormat[],
      },
    ]);
    setUrl("");
  };

  const updateSource = (id: string, updates: Partial<SourceInput>) => {
    setSources((current) =>
      current.map((source) => (source.id === id ? { ...source, ...updates } : source)),
    );
  };

  const toggleExport = (id: string, format: ExportFormat) => {
    const source = sources.find((item) => item.id === id);
    if (!source) return;
    updateSource(id, {
      exports: source.exports.includes(format)
        ? source.exports.filter((item) => item !== format)
        : [...source.exports, format],
    });
  };

  const moveTo = (stage: Stage) => {
    setNotice("");
    setError("");
    setActiveStage(stage);
  };

  const requestScan = () => {
    setNotice(
      "Scanning is not connected yet. The local crawler, Playwright, axe-core, and AI sidecars need to be added before this can produce results.",
    );
  };

  const stageIndex = stages.findIndex((stage) => stage.id === activeStage);
  const currentStage = stages[stageIndex];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark"><Sparkles size={19} /></span>
          <span className="brand-copy">
            <strong>ADA Remediation</strong>
            <span>AI TOOL</span>
          </span>
          <ChevronDown size={15} className="brand-chevron" />
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <button className="workspace-switch" onClick={() => moveTo("inputs")}>
          <span className="workspace-icon"><Layers3 size={16} /></span>
          <span>New session</span>
          <ChevronDown size={14} />
        </button>
        <div className="nav-heading">REMEDIATION FLOW</div>
        <nav className="step-nav" aria-label="Remediation workflow">
          {stages.map((stage, index) => {
            const Icon = stage.icon;
            const active = activeStage === stage.id;
            return (
              <button
                key={stage.id}
                className={`step-link ${active ? "active" : ""}`}
                onClick={() => moveTo(stage.id)}
                aria-current={active ? "step" : undefined}
              >
                <span className="step-icon"><Icon size={16} /></span>
                <span>{stage.label}</span>
                {stage.id === "inputs" && sources.length > 0 && (
                  <span className="step-count">{sources.length}</span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp size={17} /></div>
            <strong>Getting started</strong>
            <p>Add a folder or a site to set up your first remediation session.</p>
            <button onClick={() => moveTo("inputs")}>View setup <ArrowUpRight size={13} /></button>
          </div>
          <div className="profile-row">
            <div className="avatar">NC</div>
            <div className="profile-copy"><strong>Local workspace</strong><span>Private session</span></div>
            <Menu size={17} />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Remediation</span><span className="crumb-slash">/</span><strong>{currentStage.label}</strong></div>
          <div className="topbar-right">
            <div className="local-badge"><span /> Local session</div>
            <button className="icon-button" aria-label="Help"><CircleHelp size={18} /></button>
            <div className="avatar avatar-small">NC</div>
          </div>
        </header>

        <div className="content-wrap">
          <div className="page-heading">
            <div>
              <div className="eyebrow">ACCESSIBILITY WORKFLOW <span>·</span> STEP {String(stageIndex + 1).padStart(2, "0")} OF 06</div>
              <h1>{headingFor(activeStage)}</h1>
              <p>{descriptionFor(activeStage)}</p>
            </div>
            <div className="heading-status"><span className="status-dot" /> Draft session</div>
          </div>

          <div className="progress-track" aria-label={`Step ${stageIndex + 1} of ${stages.length}`}>
            {stages.map((stage, index) => (
              <span key={stage.id} className={index <= stageIndex ? "progress-segment filled" : "progress-segment"} />
            ))}
          </div>

          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {notice && <div className="alert alert-info" role="status">{notice}</div>}

          {activeStage === "inputs" && (
            <InputsStage
              sources={sources}
              url={url}
              sourceKind={sourceKind}
              onUrlChange={setUrl}
              onKindChange={setSourceKind}
              onAddLocal={addLocalSources}
              onAddWebsite={addWebsite}
              onRemove={(id) => setSources((current) => current.filter((source) => source.id !== id))}
            />
          )}
          {activeStage === "settings" && (
            <SettingsStage
              sources={sources}
              onPromptChange={(id, prompt) => updateSource(id, { prompt })}
              onToggleExport={toggleExport}
            />
          )}
          {activeStage === "scan" && <ScanStage onScan={requestScan} />}
          {activeStage === "review" && <EmptyStage stage="review" />}
          {activeStage === "export" && <EmptyStage stage="export" />}
          {activeStage === "publish" && <PublishStage />}

          <footer className="footer-actions">
            <div className="footer-note"><LockKeyhole size={14} /> Your session stays on this device.</div>
            <div className="button-row">
              {stageIndex > 0 && (
                <Button variant="outline" onClick={() => moveTo(stages[stageIndex - 1].id)}>Back</Button>
              )}
              {activeStage === "inputs" && (
                <Button disabled={sources.length === 0} onClick={() => moveTo("settings")}>
                  Configure session <ArrowRight size={16} />
                </Button>
              )}
              {activeStage === "settings" && (
                <Button disabled={sources.length === 0} onClick={() => moveTo("scan")}>
                  Continue to scan <ArrowRight size={16} />
                </Button>
              )}
              {activeStage === "scan" && (
                <Button variant="outline" onClick={requestScan}>Check integrations <ArrowRight size={16} /></Button>
              )}
              {activeStage === "review" && (
                <Button disabled onClick={() => moveTo("export")}>Approve results <ArrowRight size={16} /></Button>
              )}
              {activeStage === "export" && (
                <Button disabled onClick={() => moveTo("publish")}>Continue <ArrowRight size={16} /></Button>
              )}
              {activeStage === "publish" && <Button variant="outline" onClick={() => moveTo("inputs")}>Finish session</Button>}
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}

function headingFor(stage: Stage) {
  return {
    inputs: "What would you like to remediate?",
    settings: "Tune your remediation",
    scan: "Scan and generate fixes",
    review: "Review generated changes",
    export: "Export approved content",
    publish: "Apply changes to your site",
  }[stage];
}

function descriptionFor(stage: Stage) {
  return {
    inputs: "Bring together local files and web content. You can add multiple sources to one session.",
    settings: "Set guidance and output preferences for each source before the scan begins.",
    scan: "Find accessibility issues, generate suggested fixes, and prepare them for your review.",
    review: "Inspect each suggestion, make edits, and approve only the changes you want to keep.",
    export: "Choose a format for taking approved, accessible content into your destination.",
    publish: "Connect to a supported site and choose exactly where approved changes should be applied.",
  }[stage];
}

function InputsStage({
  sources,
  url,
  sourceKind,
  onUrlChange,
  onKindChange,
  onAddLocal,
  onAddWebsite,
  onRemove,
}: {
  sources: SourceInput[];
  url: string;
  sourceKind: "moodle" | "wordpress";
  onUrlChange: (value: string) => void;
  onKindChange: (value: "moodle" | "wordpress") => void;
  onAddLocal: () => void;
  onAddWebsite: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="stage-layout">
      <section className="source-column">
        <div className="section-title-row">
          <div><h2>Add your sources</h2><p>Choose the content you want to check.</p></div>
          <span className="source-count">{sources.length} added</span>
        </div>
        <div className="source-options">
          <Card className="source-option">
            <CardContent className="source-option-inner">
              <div className="source-icon local"><FolderOpen size={19} /></div>
              <div className="source-option-copy">
                <h3>Local files</h3>
                <p>Select a folder with images or PDFs to prepare for review.</p>
                <Button variant="outline" size="sm" onClick={onAddLocal}><Plus size={15} /> Choose folder</Button>
              </div>
            </CardContent>
          </Card>
          <Card className="source-option">
            <CardContent className="source-option-inner">
              <div className="source-icon web"><Globe2 size={19} /></div>
              <div className="source-option-copy">
                <h3>Website or course</h3>
                <p>Add a Moodle course or WordPress site URL.</p>
                <div className="website-add">
                  <select aria-label="Website type" value={sourceKind} onChange={(event) => onKindChange(event.target.value as "moodle" | "wordpress")}>
                    <option value="moodle">Moodle</option>
                    <option value="wordpress">WordPress</option>
                  </select>
                  <div className="url-entry">
                    <Link2 size={15} />
                    <input
                      type="url"
                      value={url}
                      placeholder="https://example.edu/course"
                      aria-label="Website URL"
                      onChange={(event) => onUrlChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") onAddWebsite();
                      }}
                    />
                    <button onClick={onAddWebsite} aria-label="Add website"><Plus size={16} /></button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="section-title-row added-title">
          <div><h2>Session sources</h2><p>These sources will be included in this session.</p></div>
        </div>
        {sources.length === 0 ? (
          <div className="empty-sources">
            <div className="empty-icon"><Upload size={19} /></div>
            <strong>Your session is ready for sources</strong>
            <span>Add a folder, Moodle course, or WordPress site to get started.</span>
          </div>
        ) : (
          <div className="source-list">
            {sources.map((source) => (
              <div className="source-row" key={source.id}>
                <span className={`source-row-icon ${source.kind}`}>
                  {source.kind === "local" ? <FolderOpen size={17} /> : <Globe2 size={17} />}
                </span>
                <span className="source-row-copy">
                  <strong>{source.label}</strong>
                  <span>{source.kind === "local" ? "Local folder" : source.kind === "moodle" ? "Moodle course" : "WordPress site"} · {source.location}</span>
                </span>
                <button className="icon-button remove-button" aria-label={`Remove ${source.label}`} onClick={() => onRemove(source.id)}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </section>
      <aside className="side-column">
        <Card className="side-card">
          <CardContent>
            <div className="side-card-heading"><span className="side-card-icon"><ShieldCheck size={17} /></span><span>What we check</span></div>
            <ul className="check-list">
              <li><span><FileImage size={15} /></span> Image alternative text</li>
              <li><span className="contrast-icon">Aa</span> Text and background contrast</li>
              <li><span><FileText size={15} /></span> PDF content and structure</li>
            </ul>
            <div className="wcag-note"><span className="wcag-mark">2.1</span><span><strong>WCAG 2.1 focused</strong><small>Suggestions remain yours to review.</small></span></div>
          </CardContent>
        </Card>
        <div className="privacy-note"><LockKeyhole size={15} /><span><strong>Private by design</strong><br />No content is uploaded until you connect an AI or site integration.</span></div>
      </aside>
    </div>
  );
}

function SettingsStage({
  sources,
  onPromptChange,
  onToggleExport,
}: {
  sources: SourceInput[];
  onPromptChange: (id: string, prompt: string) => void;
  onToggleExport: (id: string, format: ExportFormat) => void;
}) {
  if (!sources.length) {
    return <EmptyNotice title="Add a source first" detail="Go back to Inputs to choose a folder or website for this session." />;
  }
  return (
    <div className="settings-list">
      <div className="integration-callout"><Sparkles size={17} /><span><strong>AI generation is not connected yet.</strong> These settings will be used when the local model integration is added.</span></div>
      {sources.map((source) => (
        <Card className="settings-card" key={source.id}>
          <CardContent>
            <div className="settings-source-heading">
              <span className={`source-row-icon ${source.kind}`}>{source.kind === "local" ? <FolderOpen size={17} /> : <Globe2 size={17} />}</span>
              <div><strong>{source.label}</strong><span>{source.location}</span></div>
              <span className="settings-source-type">{source.kind === "local" ? "LOCAL" : source.kind.toUpperCase()}</span>
            </div>
            <label className="field-label" htmlFor={`prompt-${source.id}`}>ALT TEXT SYSTEM PROMPT</label>
            <textarea id={`prompt-${source.id}`} rows={3} value={source.prompt} onChange={(event) => onPromptChange(source.id, event.target.value)} />
            <div className="settings-bottom">
              <div><span className="field-label">EXPORT FORMATS</span><div className="format-options">
                <FormatToggle checked={source.exports.includes("docx")} onClick={() => onToggleExport(source.id, "docx")}>DOCX</FormatToggle>
                <FormatToggle checked={source.exports.includes("html")} onClick={() => onToggleExport(source.id, "html")}>HTML</FormatToggle>
                <FormatToggle checked={source.exports.includes("site")} onClick={() => onToggleExport(source.id, "site")}>SITE PACKAGE</FormatToggle>
              </div></div>
              <div className="contrast-setting"><span className="field-label">MINIMUM CONTRAST</span><strong>4.5:1 <span>WCAG AA</span></strong></div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function FormatToggle({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: string }) {
  return <button className={`format-toggle ${checked ? "selected" : ""}`} onClick={onClick} aria-pressed={checked}>{checked && <Check size={12} />}{children}</button>;
}

function ScanStage({ onScan }: { onScan: () => void }) {
  const integrations = [
    { name: "Local file crawler", detail: "Recursive image and PDF discovery", icon: FolderOpen },
    { name: "Browser automation", detail: "Playwright and Chromium", icon: Globe2 },
    { name: "Accessibility scanner", detail: "axe-core and contrast analysis", icon: ScanSearch },
    { name: "AI & PDF tools", detail: "llama-server and PyMuPDF", icon: Sparkles },
  ];
  return (
    <div className="scan-layout">
      <Card className="scan-card">
        <CardContent>
          <div className="scan-card-top"><div className="scan-orb"><ScanSearch size={22} /></div><div><h2>Ready when integrations are connected</h2><p>Connect the scanning and generation tools to process your sources. Nothing will be changed without your review.</p></div></div>
          <div className="integration-list">
            {integrations.map(({ name, detail, icon: Icon }) => (
              <div className="integration-row" key={name}><span className="integration-icon"><Icon size={16} /></span><span><strong>{name}</strong><small>{detail}</small></span><span className="integration-pending">Not connected</span></div>
            ))}
          </div>
          <Button variant="outline" onClick={onScan}><ScanSearch size={16} /> Check integrations</Button>
        </CardContent>
      </Card>
      <div className="scan-callout"><LockKeyhole size={16} /><span><strong>Nothing runs in the background</strong><br />Crawling and model processing will start only when the integrations are installed and you choose to begin.</span></div>
    </div>
  );
}

function EmptyStage({ stage }: { stage: "review" | "export" }) {
  return (
    <div className="empty-workflow">
      <div className="empty-workflow-icon">{stage === "review" ? <ShieldCheck size={23} /> : <ArrowDownToLine size={23} />}</div>
      <h2>{stage === "review" ? "No suggestions to review yet" : "No approved content to export"}</h2>
      <p>{stage === "review" ? "Complete a scan to see suggested alt text, contrast fixes, and accessible PDF content here." : "After reviewing and approving suggestions, choose DOCX, single-file HTML, or an HTML site package."}</p>
      <span className="pending-pill"><span /> Waiting for scan results</span>
    </div>
  );
}

function PublishStage() {
  return (
    <div className="publish-grid">
      <Card className="publish-card"><CardContent><span className="publish-icon moodle"><BookOpen size={21} /></span><span className="publish-tag">MOODLE</span><h2>Update a course</h2><p>Authenticate in a browser, review course pages, then apply approved content with Moodle editing enabled.</p><Button variant="outline" disabled>Connect integration <ArrowRight size={15} /></Button></CardContent></Card>
      <Card className="publish-card"><CardContent><span className="publish-icon wordpress"><Globe2 size={21} /></span><span className="publish-tag">WORDPRESS</span><h2>Update a website</h2><p>Authenticate to WordPress, choose a page or post, and append approved accessible content.</p><Button variant="outline" disabled>Connect integration <ArrowRight size={15} /></Button></CardContent></Card>
      <div className="publish-warning"><MousePointer2 size={16} /><span>Automatic updates should show a before-and-after preview and require explicit confirmation before publishing.</span></div>
    </div>
  );
}

function EmptyNotice({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-sources"><div className="empty-icon"><FolderOpen size={19} /></div><strong>{title}</strong><span>{detail}</span></div>;
}

export default App;
