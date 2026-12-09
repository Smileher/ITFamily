import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { chromium } from "playwright";

// Build with a temporary Tauri config using this identifier, then set ITHOME_WINDOW_EXE.
const identifier = "com.smileher.ithomedesktop.windowtest";
const executable = process.env.ITHOME_WINDOW_EXE;
const data = path.join(process.env.LOCALAPPDATA, identifier);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Native window operations stay outside IPC permissions and use an isolated app identity.
function placement(pid, action = "read", left = 100, top = 80) {
  const script = `
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WindowTest {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Placement { public int Length, Flags, Show; public Point Min, Max; public Rect Normal; }
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref Placement p);
  [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr h, ref Placement p);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int command);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  private delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder t, int c);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint message, IntPtr w, IntPtr l);
  public static IntPtr MainWindow(uint pid) {
    IntPtr result = IntPtr.Zero;
    EnumWindows((h,l) => {
      uint owner; GetWindowThreadProcessId(h, out owner);
      var title = new StringBuilder(300); GetWindowText(h, title, 300);
      if (owner == pid && title.ToString().StartsWith("ITFamily")) { result = h; return false; }
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
'@
[void][WindowTest]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$taskHandle = [WindowTest]::MainWindow(${pid})
if ($taskHandle -eq 0) { throw 'Missing isolated main window' }
${action === "normal" ? "[void][WindowTest]::ShowWindow($taskHandle, 9)" : ""}
$taskPlacement = [WindowTest+Placement]::new()
$taskPlacement.Length = [Runtime.InteropServices.Marshal]::SizeOf($taskPlacement)
if (-not [WindowTest]::GetWindowPlacement($taskHandle, [ref]$taskPlacement)) { throw 'GetWindowPlacement failed' }
${action === "normal" ? `
$taskScale = [WindowTest]::GetDpiForWindow($taskHandle) / 96.0
$taskRect = [WindowTest+Rect]::new()
$taskRect.Left = ${left}
$taskRect.Top = ${top}
$taskRect.Right = ${left} + [int](940 * $taskScale)
$taskRect.Bottom = ${top} + [int](620 * $taskScale)
$taskPlacement.Normal = $taskRect
$taskPlacement.Flags = 0
$taskPlacement.Show = 1
if (-not [WindowTest]::SetWindowPlacement($taskHandle, [ref]$taskPlacement)) { throw 'SetWindowPlacement failed' }
` : action === "maximize" ? "[void][WindowTest]::ShowWindow($taskHandle, 3)" : action === "minimize" ? "[void][WindowTest]::ShowWindow($taskHandle, 6)" : action === "restore" ? "[void][WindowTest]::ShowWindow($taskHandle, 9)" : action === "close" ? "if (-not [WindowTest]::PostMessage($taskHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'WM_CLOSE failed' }" : ""}
if ('${action}' -eq 'normal') {
  [pscustomobject]@{normal_position=@($taskPlacement.Normal.Left,$taskPlacement.Normal.Top,$taskPlacement.Normal.Right,$taskPlacement.Normal.Bottom)} | ConvertTo-Json -Compress
} else {
  [pscustomobject]@{normal_position=@($taskPlacement.Normal.Left,$taskPlacement.Normal.Top,$taskPlacement.Normal.Right,$taskPlacement.Normal.Bottom); maximized=[WindowTest]::IsZoomed($taskHandle)} | ConvertTo-Json -Compress
}
`;
  const result = spawnSync("pwsh", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

async function firstVisible(start) {
  // Install the show-event hook before launch so a default-size flash cannot pass.
  const script = `
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public class FirstVisible {
  delegate void Callback(IntPtr hook, uint ev, IntPtr h, int obj, int child, uint thread, uint time);
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct Placement { public int Length, Flags, Show; public Point Min, Max; public Rect Normal; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr H; public uint M; public UIntPtr W; public IntPtr L; public uint T; public Point P; public uint Private; }
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, Callback fn, uint pid, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg msg, IntPtr h, uint min, uint max);
  [DllImport("user32.dll")] static extern void PostQuitMessage(int code);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int count);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref Placement p);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  public static void Watch(string executable) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    Callback fn = (hook, ev, h, obj, child, thread, time) => {
      if (obj != 0 || child != 0) return;
      var title = new StringBuilder(300); GetWindowText(h, title, 300);
      if (!title.ToString().StartsWith("ITFamily")) return;
      uint pid; GetWindowThreadProcessId(h, out pid);
      try { if (!String.Equals(Process.GetProcessById((int)pid).MainModule.FileName, executable, StringComparison.OrdinalIgnoreCase)) return; } catch { return; }
      var p = new Placement(); p.Length = Marshal.SizeOf(p);
      if (!GetWindowPlacement(h, ref p)) return;
      Console.WriteLine("{\\"normal_position\\":[" + p.Normal.Left + "," + p.Normal.Top + "," + p.Normal.Right + "," + p.Normal.Bottom + "],\\"maximized\\":" + (p.Show == 3 ? "true" : "false") + "}");
      PostQuitMessage(0);
    };
    var installed = SetWinEventHook(0x8002, 0x8002, IntPtr.Zero, fn, 0, 0, 0);
    if (installed == IntPtr.Zero) throw new Exception("Window show hook unavailable");
    Console.WriteLine("ready");
    Msg message; while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) {}
    UnhookWinEvent(installed); GC.KeepAlive(fn);
  }
}
'@
[FirstVisible]::Watch('${path.resolve(executable).replaceAll("'", "''")}')
`;
  const watcher = spawn("pwsh", ["-NoProfile", "-Command", script], { windowsHide: true });
  let output = "", errors = "", timer;
  watcher.stderr.on("data", (value) => { errors += value; });
  try {
    const shown = new Promise((resolve, reject) => {
      watcher.stdout.on("data", (value) => {
        output += value;
        if (output.includes("ready") && !output.includes("started")) { output += "started\n"; start(); }
        const line = output.split(/\r?\n/).find((line) => line.startsWith("{"));
        if (line) resolve(JSON.parse(line));
      });
      watcher.on("exit", (code) => { if (code !== 0) reject(new Error(errors || `show hook exited ${code}`)); });
    });
    return await Promise.race([shown, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`No initial window show observed: ${errors}`)), 30000); })]);
  } finally { clearTimeout(timer); watcher.kill(); }
}

test("native_window_memory_survives_tray_recreation_process_exit_and_minimization", { timeout: 240000 }, async () => {
  assert.ok(executable, "Set ITHOME_WINDOW_EXE to a build using the windowtest identifier");
  assert.ok((await fs.readFile(executable)).includes(Buffer.from(identifier)), "Never use the user's normal app identity");
  await assert.rejects(fs.access(path.join(data, "session.bin")), { code: "ENOENT" });
  const port = await new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => { const value = server.address().port; server.close(() => resolve(value)); });
  });
  const children = [], browsers = [];
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=*` };
  const launch = () => {
    const child = spawn(executable, [], { stdio: "ignore", windowsHide: false, env });
    children.push(child);
    return child;
  };
  const call = (page, command, args = {}) => page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
  async function connect(child) {
    let lastError;
    for (let attempt = 0; attempt < 100; attempt++) {
      assert.equal(child.exitCode, null, "isolated process remains alive");
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/version`);
        const endpoint = (await response.json()).webSocketDebuggerUrl;
        const browser = await chromium.connectOverCDP(endpoint);
        browsers.push(browser);
        const page = browser.contexts()[0].pages().find((value) => /localhost|tauri\.localhost/.test(value.url()));
        if (page) {
          // CDP defaults to simulated light mode; use the actual native preference.
          await page.emulateMedia({ colorScheme: null });
          await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
          await page.locator(".app").waitFor();
          await page.locator("#startup-splash").waitFor({ state: "detached", timeout: 45000 });
          return page;
        }
        await browser.close();
      } catch (error) { lastError = error; }
      await delay(300);
    }
    throw new Error("Isolated window did not become ready", { cause: lastError });
  }
  async function close(child, page, exit) {
    const completed = exit ? new Promise((resolve) => child.once("exit", resolve)) : page.waitForEvent("close");
    placement(child.pid, "close");
    await completed;
    if (exit) assert.equal(child.exitCode, 0);
    else assert.equal(child.exitCode, null, "window destruction retains the notification process");
  }
  async function reopen(child) {
    const saved = JSON.parse(await fs.readFile(path.join(data, "window-state.json"), "utf8"));
    let exited;
    const shown = await firstVisible(() => {
      const next = launch();
      exited = new Promise((resolve, reject) => next.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Second instance exited ${code}`))));
    });
    assert.deepEqual(shown, saved, "background recreation first appears with the saved placement");
    await exited;
    return connect(child);
  }
  async function themeMatches(page, expected) {
    await page.locator(`.app.${expected}`).waitFor();
    await page.waitForFunction(async (expected) => (await window.__TAURI_INTERNALS__.invoke("bootstrap")).settings.theme === expected, expected);
    assert.equal(await call(page, "plugin:window|theme", { label: "main" }), expected);
  }
  try {
    let child = launch();
    let page = await connect(child);
    const boot = await call(page, "bootstrap");
    assert.equal(boot.profile.id, 0);
    await call(page, "save_settings", { settings: { ...boot.settings, autoOpenArticle: false, backgroundNoticeSeen: true, notificationsEnabled: true, backgroundNotifications: true } });
    await page.reload();
    await page.locator("#startup-splash").waitFor({ state: "detached", timeout: 45000 });
    for (const theme of ["light", "dark", "light"]) {
      if (!await page.locator(`.app.${theme}`).count()) await page.getByRole("button", { name: theme === "dark" ? "切换深色" : "切换浅色", exact: true }).click();
      await themeMatches(page, theme);
    }
    const expected = placement(child.pid, "normal").normal_position;
    await delay(300);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: false });
    await close(child, page, false);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(data, "window-state.json"), "utf8")), { normal_position: expected, maximized: false });
    page = await reopen(child);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: false }, "tray recreation restores normal geometry");
    await themeMatches(page, "light");
    await page.getByRole("button", { name: "切换深色", exact: true }).click();
    await themeMatches(page, "dark");
    placement(child.pid, "maximize");
    await delay(300);
    await close(child, page, false);
    page = await reopen(child);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: true }, "tray recreation restores maximization and its normal rectangle");
    await themeMatches(page, "dark");
    placement(child.pid, "minimize");
    await delay(300);
    await close(child, page, false);
    page = await reopen(child);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: true }, "minimized maximized window reopens visibly maximized");
    await call(page, "save_settings", { settings: { ...(await call(page, "bootstrap")).settings, backgroundNotifications: false } });
    await close(child, page, true);
    const firstMaximized = await firstVisible(() => { child = launch(); });
    assert.deepEqual(firstMaximized, { normal_position: expected, maximized: true }, "the first visible frame already has the saved maximized placement");
    page = await connect(child);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: true }, "new process restores maximization");
    await themeMatches(page, "dark");
    placement(child.pid, "restore");
    await delay(300);
    assert.deepEqual(placement(child.pid), { normal_position: expected, maximized: false }, "restoring preserves the original normal geometry");
    const moved = placement(child.pid, "normal", 140, 100).normal_position;
    await close(child, page, true);
    const firstNormal = await firstVisible(() => { child = launch(); });
    assert.deepEqual(firstNormal, { normal_position: moved, maximized: false }, "the first visible frame already has the saved normal placement");
    page = await connect(child);
    assert.deepEqual(placement(child.pid), { normal_position: moved, maximized: false }, "new process restores the moved normal window");
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(data, "window-state.json"), "utf8")), { normal_position: moved, maximized: false });
    await close(child, page, true);
  } finally {
    for (const browser of browsers) await browser.close().catch(() => {});
    for (const child of children) if (child.exitCode === null) child.kill();
  }
});
