import { invoke, isTauri } from "@tauri-apps/api/core";

export type DiagnosticOperation = "startup" | "news" | "article" | "comments" | "account" | "circle" | "settings" | "storage" | "notification" | "window" | "other";
type DiagnosticEvent = "runtime-error" | "unhandled-rejection" | "invoke-failed";
const recent = new Map<string, number>();

export function diagnosticOperation(command: string): DiagnosticOperation {
  if (command === "bootstrap") return "startup";
  if (/notice|notification|badge/.test(command)) return "notification";
  if (/circle/.test(command)) return "circle";
  if (/login|logout|account|user_data|device_tail/.test(command)) return "account";
  if (/settings/.test(command)) return "settings";
  if (/stats|clear_data|cache_image|save_image|diagnostic/.test(command)) return "storage";
  if (/comment|vote/.test(command)) return "comments";
  if (/article|draft|favorite|local_items/.test(command)) return "article";
  if (/news|deals/.test(command)) return "news";
  if (/official|external|close_main|updates/.test(command)) return "window";
  return "other";
}

export function reportDiagnostic(event: DiagnosticEvent, operation: DiagnosticOperation): void {
  if (!isTauri()) return;
  const key = `${event}:${operation}`;
  const now = Date.now();
  if (now - (recent.get(key) ?? -Infinity) < 3000) return;
  recent.set(key, now);
  // Only fixed categories cross IPC; messages, stacks, URLs and arguments may contain private data.
  void invoke("report_diagnostic", { event, operation }).catch(() => {});
}

export function installDiagnostics(): void {
  window.addEventListener("error", () => reportDiagnostic("runtime-error", "other"));
  window.addEventListener("unhandledrejection", () => reportDiagnostic("unhandled-rejection", "other"));
}
