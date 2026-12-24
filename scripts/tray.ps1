# The icon beside the Windows clock (scripts/tray.mjs starts this and writes one line of JSON per change to it).
# A red number = how many chats need you. Click: the window comes to the front. Quit closes that window, which stops Crewdeck.
# Ends by itself when the launcher does (its end of the pipe closes).
param([int]$Window, [string]$Icon)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class CrewdeckWin {
  delegate bool Each(IntPtr h, IntPtr x);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr x);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
  // The browser process can have more windows (a link opened in it): ours has Crewdeck at the end of its title.
  static List<IntPtr> Windows(int pid, bool ours) {
    var found = new List<IntPtr>();
    EnumWindows((h, x) => {
      uint p; GetWindowThreadProcessId(h, out p);
      var t = new StringBuilder(300); GetWindowText(h, t, 300);
      if (p == pid && t.Length > 0 && IsWindowVisible(h) && (!ours || t.ToString().EndsWith("Crewdeck"))) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static int Front(int pid) {
    var w = Windows(pid, true);
    foreach (var h in w) { if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); }
    return w.Count;
  }
  // The launcher stops everything once the browser has ended, so all its windows get the same as a click on X.
  public static int Close(int pid) {
    var w = Windows(pid, false);
    foreach (var h in w) PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero);
    return w.Count;
  }
}
'@
$base = New-Object System.Drawing.Icon $Icon, 32, 32
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $base

# The icon with a red circle and the number (9+ from ten), over its lower right corner.
$script:drawn = [IntPtr]::Zero
function Set-Badge([int]$n) {
  $old = $script:drawn
  $script:drawn = [IntPtr]::Zero
  if ($n -gt 0) {
    $bmp = New-Object System.Drawing.Bitmap 32, 32
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $plain = [System.Drawing.Bitmap]::FromHicon($base.Handle) # not DrawIcon: it can't read an icon stored as PNG
    $g.DrawImage($plain, 0, 0, 32, 32); $plain.Dispose()
    $g.FillEllipse([System.Drawing.Brushes]::Crimson, 9, 9, 23, 23)
    $font = New-Object System.Drawing.Font 'Segoe UI', $(if ($n -gt 9) { 14 } else { 18 }), 'Bold', 'Pixel'
    $mid = New-Object System.Drawing.StringFormat; $mid.Alignment = 'Center'; $mid.LineAlignment = 'Center'
    $g.DrawString($(if ($n -gt 9) { '9+' } else { "$n" }), $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 7, 9, 27, 24), $mid)
    $script:drawn = $bmp.GetHicon()
    $tray.Icon = [System.Drawing.Icon]::FromHandle($script:drawn)
    if ($env:CREWDECK_TRAY_TEST) { $bmp.Save($env:CREWDECK_TRAY_TEST) }
    $font.Dispose(); $mid.Dispose(); $g.Dispose(); $bmp.Dispose()
  } else { $tray.Icon = $base }
  if ($old -ne [IntPtr]::Zero) { [void][CrewdeckWin]::DestroyIcon($old) }
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$open = $menu.Items.Add('Open Crewdeck')
$open.add_Click({ [void][CrewdeckWin]::Front($Window) })
$quit = $menu.Items.Add('Quit Crewdeck')
$quit.add_Click({ [void][CrewdeckWin]::Close($Window) })
$tray.ContextMenuStrip = $menu
$tray.add_MouseClick({ if ($_.Button -eq 'Left') { [void][CrewdeckWin]::Front($Window) } })

$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), ([System.Text.Encoding]::UTF8)
$script:line = $in.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$timer.add_Tick({
  if (-not $script:line.IsCompleted) { return }
  $text = $script:line.Result
  if ($null -eq $text) { $tray.Visible = $false; [System.Windows.Forms.Application]::Exit(); return }
  $script:line = $in.ReadLineAsync()
  $s = $text | ConvertFrom-Json
  $tray.Text = $s.tip.Substring(0, [Math]::Min(63, $s.tip.Length)) # Windows takes no more
  $open.Text = $s.open; $quit.Text = $s.quit
  Set-Badge $s.waiting
  $tray.Visible = $s.on
  if ($s.click -and $env:CREWDECK_TRAY_TEST) { $menu.Items[[int]$s.click - 1].PerformClick() }
  if ($env:CREWDECK_TRAY_TEST) { [Console]::Out.WriteLine("shown $($s.on) $($s.waiting) $($tray.Text)") }
})
$timer.Start()
[System.Windows.Forms.Application]::Run()
$tray.Dispose()
