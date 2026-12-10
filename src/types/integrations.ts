export type SourceKind = "local" | "moodle" | "wordpress";

export type ExportFormat = "docx" | "html" | "site";

export type ReviewStatus = "needs-review" | "approved" | "skipped";

export type SourceInput = {
  id: string;
  kind: SourceKind;
  label: string;
  location: string;
  prompt: string;
  exports: ExportFormat[];
  files?: File[];
};

export type ScanItem = {
  id: string;
  sourceId: string;
  sourceLabel: string;
  sourceKind: SourceKind;
  type: "alt" | "contrast" | "pdf";
  status: ReviewStatus;
  location: string;
  selector?: string;
  current: string;
  suggestion: string;
  reason: string;
  ratio: number | null;
};

export type IntegrationHealth = {
  ok: boolean;
  integrations: {
    localFiles: boolean;
    playwright: boolean;
    chromiumInstalled: boolean;
    axeCore: boolean;
    pdfExtractor: boolean;
    llamaServer: boolean;
  };
  aiConfigured: boolean;
  model: {
    status: "not-installed" | "downloading" | "starting" | "ready" | "error";
    modelName: string;
    downloadedBytes: number;
    totalBytes: number;
    recommendedModel: string;
    recommendedBytes: number;
    reason: string;
  };
  maxPages: number;
};

export type ScanResult = {
  items: ScanItem[];
  warnings: string[];
  scannedAt: string;
};
