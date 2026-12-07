# Activity watcher for Claude Buddy (started hidden by electron/main.cjs, which prepends $ParentPid).
# Prints one JSON line whenever the foreground app (process name + window title) or the microphone
# state changes. Nothing leaves the machine: main.cjs only turns this into a coarse "kind" for the page.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class BuddyFg {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static uint Pid; public static string Title;
  public static void Read() {
    IntPtr h = GetForegroundWindow(); uint p; GetWindowThreadProcessId(h, out p); Pid = p;
    StringBuilder sb = new StringBuilder(512); GetWindowText(h, sb, 512); Title = sb.ToString();
  }
}
"@

# Windows records microphone use per app; LastUsedTimeStop = 0 means "using it right now".
$micRoot = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
function Get-MicUser {
  foreach ($k in (Get-ChildItem $micRoot -Recurse)) {
    $v = Get-ItemProperty $k.PSPath
    if ($v.LastUsedTimeStart -gt 0 -and $v.LastUsedTimeStop -eq 0) { return $k.PSChildName }
  }
  return ''
}

$last = ''; $i = 0; $mic = ''
while ($true) {
  if ($i % 5 -eq 0 -and -not (Get-Process -Id $ParentPid)) { exit }
  if ($i % 3 -eq 0) { $mic = Get-MicUser }
  [BuddyFg]::Read()
  $name = ''
  try { $name = (Get-Process -Id ([BuddyFg]::Pid)).ProcessName } catch {}
  $line = ConvertTo-Json -Compress @{ proc = $name; title = [BuddyFg]::Title; mic = $mic }
  if ($line -ne $last) {
    try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit }
    $last = $line
  }
  $i++
  Start-Sleep -Milliseconds 1000
}
