// "Choose folder…": a browser page can't learn a folder's real path, so the server (on the same Windows machine) opens
// Windows' own Select folder dialog (the Explorer-style IFileOpenDialog with FOS_PICKFOLDERS) through PowerShell. No
// shell in between; the starting folder goes in through an environment variable. A hidden topmost owner window keeps
// the dialog in front of the browser.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ObserverFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog {}
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
    void SetOptions(uint fos); void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem item); void SetFolder(IShellItem item); void GetFolder(); void GetCurrentSelection();
    void SetFileName(); void GetFileName();
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel(); void SetFileNameLabel();
    void GetResult(out IShellItem item);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(); void GetParent();
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr bc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItem item);
  public static string Pick(IntPtr owner, string from) {
    var d = (IFileOpenDialog)new FileOpenDialog();
    uint fos; d.GetOptions(out fos);
    d.SetOptions(fos | 0x20 | 0x40); // FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM
    d.SetTitle("Choose a project folder for Claude Code");
    if (!string.IsNullOrEmpty(from)) {
      try { IShellItem f; SHCreateItemFromParsingName(from, IntPtr.Zero, typeof(IShellItem).GUID, out f); d.SetFolder(f); } catch {}
    }
    if (d.Show(owner) != 0) return null; // cancelled
    IShellItem r; d.GetResult(out r);
    string path; r.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
    return path;
  }
}
'@
$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }
$owner.Show(); $owner.Activate()
$p = [ObserverFolderPicker]::Pick($owner.Handle, $env:OBSERVER_PICK_FROM)
$owner.Close()
if ($p) { [Console]::Out.Write($p) }
`
const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64')
let busy = false

function run(exe: string, from: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded], {
      stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
      env: { ...process.env, OBSERVER_PICK_FROM: from && existsSync(from) ? from : '' },
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.on('error', reject)
    // shortcut: a dialog left open for 10 minutes is closed, the pick counts as cancelled.
    const timer = setTimeout(() => child.kill(), 10 * 60_000)
    child.on('exit', () => { clearTimeout(timer); resolve(out.trim() || null) })
  })
}

/** Opens the Windows folder dialog on this machine. Resolves to the chosen path, or null when cancelled. */
export async function pickFolder(from: unknown): Promise<string | null> {
  if (process.platform !== 'win32') throw createError({ statusCode: 501, statusMessage: 'Choose folder works on Windows only: type the path' })
  if (busy) throw createError({ statusCode: 409, statusMessage: 'The folder dialog is already open (look behind this window)' })
  busy = true
  try {
    const start = typeof from === 'string' ? from.trim() : ''
    return await run('powershell', start)
  } finally {
    busy = false
  }
}
