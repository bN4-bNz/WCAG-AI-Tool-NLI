import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { isTauri } from "@tauri-apps/api/core";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CircleHelp,
  FileText,
  FolderOpen,
  Globe2,
  Layers3,
  Link2,
  LoaderCircle,
  LockKeyhole,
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
import { getIntegrationHealth, openLoginBrowser, scanSources, startModelSetup } from "./lib/integrations";
import { downloadApprovedExport } from "./lib/exports";
import type {
  ExportFormat,
  IntegrationHealth,
  ScanItem,
  SourceInput,
} from "./types/integrations";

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

function isReadyForApproval(item: ScanItem) {
  return item.suggestion.trim().length > 0;
}

function App() {
  const [activeStage, setActiveStage] = useState<Stage>("inputs");
  const [sources, setSources] = useState<SourceInput[]>([]);
  const [url, setUrl] = useState("");
  const [sourceKind, setSourceKind] = useState<"moodle" | "wordpress">("moodle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [scanItems, setScanItems] = useState<ScanItem[]>([]);
  const [scanWarnings, setScanWarnings] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);

  const refreshHealth = async () => {
    try {
      setHealth(await getIntegrationHealth());
      setError("");
    } catch (cause) {
      setHealth(null);
      setError(cause instanceof Error ? cause.message : "Could not reach the integration service.");
    }
  };

  useEffect(() => {
    void refreshHealth();
  }, []);

  useEffect(() => {
    const setupInProgress = ["downloading", "starting"].includes(health?.model.status ?? "");
    if (health && !setupInProgress) return;
    const timer = window.setInterval(() => void refreshHealth(), 6000);
    return () => window.clearInterval(timer);
  }, [health?.ok, health?.model.status]);

  const setupModel = async () => {
    setError("");
    try {
      const model = await startModelSetup();
      setHealth((current) => current ? { ...current, model } : current);
      setNotice(`Setting up ${model.modelName}. This download can take some time.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The AI model setup could not start.");
    }
  };

  const addLocalSources = async () => {
    setError("");
    if (!isTauri()) {
      setError("Use the folder picker to choose local files.");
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

  const addLocalFiles = (files: File[]) => {
    setError("");
    const supported = files.filter((file) =>
      /\.(png|jpe?g|gif|webp|svg|avif|pdf)$/i.test(file.name),
    );
    if (supported.length === 0) {
      setError("The selected folder has no supported images or PDFs.");
      return;
    }
    const folderName = supported[0].webkitRelativePath.split("/")[0] || "Selected files";
    setSources((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        kind: "local",
        label: folderName,
        location: `${supported.length} files selected in development mode`,
        prompt: defaultPrompt,
        exports: ["docx", "html"],
        files: supported,
      },
    ]);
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

  const requestScan = async () => {
    setError("");
    setNotice("");
    setScanning(true);
    try {
      const result = await scanSources(sources);
      setScanItems(result.items);
      setScanWarnings(result.warnings);
      setActiveStage("review");
      setNotice(`Scan finished: ${result.items.length} review item${result.items.length === 1 ? "" : "s"} found.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const startLogin = async (source: SourceInput) => {
    setError("");
    setNotice("");
    try {
      const result = await openLoginBrowser(source.location);
      setNotice(`${result.message} (${source.label})`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The login browser could not be opened.");
    }
  };

  const updateScanItem = (id: string, updates: Partial<ScanItem>) => {
    setScanItems((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, ...updates };
        if ("suggestion" in updates && !isReadyForApproval(updated) && updated.status === "approved") {
          updated.status = "needs-review";
        }
        return updated;
      }),
    );
  };

  const approveRemaining = () => {
    setScanItems((current) =>
      current.map((item) =>
        item.status === "needs-review" && isReadyForApproval(item)
          ? { ...item, status: "approved" }
          : item,
      ),
    );
  };

  const goToExport = () => {
    if (!scanItems.some((item) => item.status === "approved" && isReadyForApproval(item))) {
      setError("Add a suggestion and approve at least one result before exporting.");
      return;
    }
    moveTo("export");
  };

  const downloadExport = async (format: ExportFormat) => {
    setError("");
    try {
      await downloadApprovedExport(format, scanItems, sources);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The export could not be created.");
    }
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
        </a>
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
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Remediation</span><span className="crumb-slash">/</span><strong>{currentStage.label}</strong></div>
          <div className="topbar-right">
            <div className="local-badge"><span /> Local session</div>
            <button className="icon-button" aria-label="Help"><CircleHelp size={18} /></button>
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
              onAddLocalFiles={addLocalFiles}
              onAddWebsite={addWebsite}
              onRemove={(id) => setSources((current) => current.filter((source) => source.id !== id))}
            />
          )}
          {activeStage === "settings" && (
            <SettingsStage
              sources={sources}
              onPromptChange={(id, prompt) => updateSource(id, { prompt })}
              onToggleExport={toggleExport}
              health={health}
              onInstallModel={() => void setupModel()}
            />
          )}
          {activeStage === "scan" && (
            <ScanStage
              health={health}
              sources={sources}
              scanning={scanning}
              onScan={requestScan}
              onLogin={startLogin}
              onRefresh={refreshHealth}
            />
          )}
          {activeStage === "review" && (
            <ReviewStage
              items={scanItems}
              warnings={scanWarnings}
              onUpdate={updateScanItem}
            />
          )}
          {activeStage === "export" && (
            <ExportStage items={scanItems} sources={sources} onDownload={downloadExport} />
          )}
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
                <Button variant="outline" onClick={() => void refreshHealth()}>Refresh status</Button>
              )}
              {activeStage === "review" && (
                <>
                  <Button variant="outline" onClick={approveRemaining}>Approve remaining</Button>
                  <Button
                    disabled={!scanItems.some((item) => item.status === "approved" && isReadyForApproval(item))}
                    onClick={goToExport}
                  >
                    Continue to export <ArrowRight size={16} />
                  </Button>
                </>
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
  onAddLocalFiles,
  onAddWebsite,
  onRemove,
}: {
  sources: SourceInput[];
  url: string;
  sourceKind: "moodle" | "wordpress";
  onUrlChange: (value: string) => void;
  onKindChange: (value: "moodle" | "wordpress") => void;
  onAddLocal: () => void;
  onAddLocalFiles: (files: File[]) => void;
  onAddWebsite: () => void;
  onRemove: (id: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseLocalFolder = () => {
    if (isTauri()) {
        onAddLocal();
        return;
    }
    fileInput.current?.click();
  };

  return (
    <section className="source-column">
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept=".png,.jpg,.jpeg,.gif,.webp,.svg,.avif,.pdf"
          multiple
          {...{ webkitdirectory: "" }}
          aria-label="Choose a local folder"
          onChange={(event) => {
            if (event.currentTarget.files) onAddLocalFiles(Array.from(event.currentTarget.files));
            event.currentTarget.value = "";
          }}
        />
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
                <Button variant="outline" size="sm" onClick={chooseLocalFolder}><Plus size={15} /> Choose folder</Button>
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
  );
}

function SettingsStage({
  sources,
  onPromptChange,
  onToggleExport,
  health,
  onInstallModel,
}: {
  sources: SourceInput[];
  onPromptChange: (id: string, prompt: string) => void;
  onToggleExport: (id: string, format: ExportFormat) => void;
  health: IntegrationHealth | null;
  onInstallModel: () => void;
}) {
  if (!sources.length) {
    return <EmptyNotice title="Add a source first" detail="Go back to Inputs to choose a folder or website for this session." />;
  }
  const model = health?.model;
  const aiAvailable = health?.aiConfigured ?? false;
  const installInProgress = model?.status === "downloading" || model?.status === "starting";
  const modelProgress = model?.totalBytes
    ? Math.min(100, (model.downloadedBytes / model.totalBytes) * 100)
    : 0;
  return (
    <div className="settings-list">
      <Card className="settings-card">
        <CardContent>
          <div className="settings-source-heading">
            <span className="source-row-icon local"><Sparkles size={17} /></span>
            <div>
              <strong>{aiAvailable ? "Vision model endpoint ready" : "Set up AI image descriptions"}</strong>
              <span>{aiAvailable ? model?.modelName || "Configured local endpoint" : `Recommended: ${model?.recommendedModel ?? "Qwen3-VL"} · ${model?.recommendedBytes ? (model.recommendedBytes / 1e9).toFixed(1) : "about 2–21"} GB download`}</span>
            </div>
          </div>
          <p className="integration-callout">
            Download is started only when you choose the button. The model runs locally; model files are stored in the app’s user-data folder, outside this project. Device memory is checked locally to select a 2B, 4B, 8B, or 32B model and is not saved or sent anywhere.
          </p>
          {installInProgress && (
            <div className="model-download-progress">
              <progress max={100} value={modelProgress} aria-label="AI model download progress" />
              <span>{model?.status === "starting" ? "Starting the local model…" : `Downloading ${Math.round(modelProgress)}%`}</span>
            </div>
          )}
          {model?.reason && <p className="service-warning">{model.reason}</p>}
          {!aiAvailable && (
            <Button disabled={!health?.ok || installInProgress} onClick={onInstallModel}>
              {installInProgress ? "Setting up local AI…" : model?.status === "error" ? "Retry AI setup" : "Download and set up AI"}
            </Button>
          )}
          <p className="integration-callout">Qwen3-VL models are published under Apache 2.0. Image suggestions are still drafts and require human review.</p>
        </CardContent>
      </Card>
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

function ScanStage({
  health,
  sources,
  scanning,
  onScan,
  onLogin,
  onRefresh,
}: {
  health: IntegrationHealth | null;
  sources: SourceInput[];
  scanning: boolean;
  onScan: () => void;
  onLogin: (source: SourceInput) => void;
  onRefresh: () => void;
}) {
  const integrations = [
    { name: "Local file crawler", detail: "Images and PDFs in selected folders", icon: FolderOpen, ready: health?.integrations.localFiles ?? false },
    { name: "Playwright + Chromium", detail: "Course and sitemap browser crawl", icon: Globe2, ready: Boolean(health?.integrations.playwright && health.integrations.chromiumInstalled) },
    { name: "axe-core", detail: "WCAG 2.1 page checks", icon: ScanSearch, ready: health?.integrations.axeCore ?? false },
    { name: "PDF text extraction", detail: "pypdf to reviewable HTML", icon: FileText, ready: health?.integrations.pdfExtractor ?? false },
    { name: "Qwen3-VL local model", detail: "Vision-based image alt-text suggestions", icon: Sparkles, ready: health?.integrations.llamaServer ?? false },
  ];
  const canScan = Boolean(health?.ok && sources.length > 0 && !scanning);
  return (
    <div className="scan-layout">
      <Card className="scan-card">
        <CardContent>
          <div className="scan-card-top"><div className="scan-orb"><ScanSearch size={22} /></div><div><h2>Run a local test scan</h2><p>Development tools run only on this computer. The test pages and the real Moodle or WordPress content you select are read-only during scanning.</p></div></div>
          <div className="integration-list">
            {integrations.map(({ name, detail, icon: Icon, ready }) => (
              <div className="integration-row" key={name}><span className="integration-icon"><Icon size={16} /></span><span><strong>{name}</strong><small>{detail}</small></span><span className={`integration-state ${ready ? "ready" : ""}`}>{ready ? "Ready" : name === "Qwen3-VL local model" ? "Set up in Settings" : health ? "Unavailable" : "Checking"}</span></div>
            ))}
          </div>
          {!health && <p className="service-warning">The local integration service is offline. The installed app starts it automatically; during development, run <code>npm run dev:full</code>.</p>}
          {sources.length === 0 && <p className="service-warning">Add a local folder or test website in Inputs before scanning.</p>}
          <div className="scan-actions">
            <Button disabled={!canScan} onClick={onScan}>
              {scanning ? <><LoaderCircle className="spin" size={18} /> Scanning…</> : <><ScanSearch size={18} /> Run scan</>}
            </Button>
            <Button variant="outline" onClick={onRefresh}>Refresh integrations</Button>
          </div>
        </CardContent>
      </Card>
      {sources.some((source) => source.kind !== "local") && (
        <Card className="login-card"><CardContent>
          <h2>Sign in before scanning private sites</h2>
          <p>Opens a separate Chromium window. Sign in to your test Moodle or WordPress site there, then return and run the scan.</p>
          {sources.filter((source) => source.kind !== "local").map((source) => (
            <Button key={source.id} variant="outline" disabled={!health?.integrations.chromiumInstalled} onClick={() => onLogin(source)}>
              <Globe2 size={18} /> Open {source.label} sign-in
            </Button>
          ))}
        </CardContent></Card>
      )}
    </div>
  );
}

function ReviewStage({
  items,
  warnings,
  onUpdate,
}: {
  items: ScanItem[];
  warnings: string[];
  onUpdate: (id: string, updates: Partial<ScanItem>) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="review-empty">
        <div className="empty-workflow-icon"><ShieldCheck size={23} /></div>
        <h2>No targeted issues were found</h2>
        <p>Review the scan warnings below. The test fixtures should report missing image alternative text and low contrast.</p>
        {warnings.map((warning) => <p className="warning-line" key={warning}>{warning}</p>)}
      </div>
    );
  }
  return (
    <div className="review-list">
      {warnings.length > 0 && (
        <div className="alert alert-info" role="status">
          {warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}
      {items.map((item) => (
        <Card className="review-card" key={item.id}>
          <CardContent>
            <div className="review-heading">
              <span className={`review-kind ${item.type}`}>{item.type === "alt" ? "ALT TEXT" : item.type === "contrast" ? "COLOR CONTRAST" : "PDF TO HTML"}</span>
              <span className={`review-status ${item.status}`}>{item.status.replace("-", " ")}</span>
            </div>
            <h2>{item.sourceLabel}</h2>
            <p className="review-location">{item.location}{item.selector ? ` · ${item.selector}` : ""}</p>
            <div className="review-details">
              <label>
                <span>Current</span>
                <textarea value={item.current} readOnly rows={item.type === "pdf" ? 4 : 2} />
              </label>
              <label>
                <span>{item.type === "pdf" ? "Extracted HTML (review before use)" : "Suggested change"}</span>
                <textarea
                  value={item.suggestion}
                  rows={item.type === "pdf" ? 6 : 2}
                  placeholder="No model suggestion. Enter a reviewed value."
                  onChange={(event) => onUpdate(item.id, { suggestion: event.target.value })}
                />
              </label>
            </div>
            <p className="review-reason">{item.reason}</p>
            <div className="review-actions">
              <Button
                variant={item.status === "approved" ? "default" : "outline"}
                disabled={item.status !== "approved" && !isReadyForApproval(item)}
                onClick={() => onUpdate(item.id, { status: item.status === "approved" ? "needs-review" : "approved" })}
              >
                {item.status === "approved" ? <Check size={17} /> : null}
                {item.status === "approved" ? "Approved" : "Approve"}
              </Button>
              <Button variant="ghost" onClick={() => onUpdate(item.id, { status: item.status === "skipped" ? "needs-review" : "skipped" })}>
                {item.status === "skipped" ? "Restore item" : "Skip"}
              </Button>
            </div>
            {!isReadyForApproval(item) && <p className="review-empty-hint">Enter a suggestion before approving this item.</p>}
          </CardContent>
        </Card>
      ))}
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

function ExportStage({
  items,
  sources,
  onDownload,
}: {
  items: ScanItem[];
  sources: SourceInput[];
  onDownload: (format: ExportFormat) => void;
}) {
  const approved = items.filter((item) => item.status === "approved" && isReadyForApproval(item));
  if (approved.length === 0) return <EmptyStage stage="export" />;
  const formats = new Set(
    approved.flatMap((item) => sources.find((source) => source.id === item.sourceId)?.exports ?? []),
  );
  return (
    <div className="export-layout">
      <Card><CardContent>
        <h2>Export {approved.length} approved item{approved.length === 1 ? "" : "s"}</h2>
        <p>Exports include approved suggestions only. Review and verify all generated content in its destination.</p>
        <div className="export-actions">
          <Button disabled={!formats.has("docx")} onClick={() => onDownload("docx")}><FileText size={18} /> Download DOCX</Button>
          <Button variant="outline" disabled={!formats.has("html")} onClick={() => onDownload("html")}><ArrowDownToLine size={18} /> Download HTML</Button>
          <Button variant="outline" disabled={!formats.has("site")} onClick={() => onDownload("site")}><FolderOpen size={18} /> Download site ZIP</Button>
        </div>
      </CardContent></Card>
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
