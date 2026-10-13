# PassKeeper auto-type helper (Windows). Started by the app (see autotype.js), never by hand.
# It stays running in the background, so the shortcut reacts instantly. It talks to the app in lines of JSON:
#   { id, action: 'foreground' }                              -> the title and program of the window you are in
#   { id, action: 'type', hwnd, steps: [ {text} | {key} ] }   -> types into that window
# Secrets arrive on stdin (never on a command line, where other programs could see them) and are never written anywhere.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$stdout.AutoFlush = $true
$stdout.NewLine = "`n"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PK {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] public struct INPUT {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public MOUSEINPUT mi;
        [FieldOffset(8)] public KEYBDINPUT ki;
    }
}
'@
$inputSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type][PK+INPUT])

function Reply($obj) { $stdout.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4)) }

function Get-Foreground {
    $h = [PK]::GetForegroundWindow()
    $sb = New-Object System.Text.StringBuilder 512
    [void][PK]::GetWindowText($h, $sb, 512)
    $procId = [uint32]0
    [void][PK]::GetWindowThreadProcessId($h, [ref]$procId)
    $name = ''
    try { $name = [System.Diagnostics.Process]::GetProcessById([int]$procId).ProcessName } catch { }
    return @{ hwnd = $h.ToInt64(); title = $sb.ToString(); process = $name }
}

function Send-Key([uint16]$vk, [uint16]$scan, [uint32]$flags) {
    $i = New-Object PK+INPUT
    $i.type = 1
    $k = New-Object PK+KEYBDINPUT
    $k.wVk = $vk; $k.wScan = $scan; $k.dwFlags = $flags
    $i.ki = $k
    [void][PK]::SendInput(1, @($i), $inputSize)
}

function Type-Text([string]$text) {
    foreach ($ch in $text.ToCharArray()) {
        Send-Key 0 ([uint16][char]$ch) 0x4          # KEYEVENTF_UNICODE: works for any character and any keyboard layout
        Send-Key 0 ([uint16][char]$ch) 0x6          # ... and release
        Start-Sleep -Milliseconds 6
    }
}

function Press-Key([string]$name) {
    $vk = @{ tab = 0x09; enter = 0x0D }[$name]
    if (-not $vk) { return }
    Send-Key $vk 0 0
    Send-Key $vk 0 0x2
    Start-Sleep -Milliseconds 30
}

function Do-Type($req) {
    $target = [IntPtr]([int64]$req.hwnd)

    # The shortcut keys the user just pressed must be let go first, or the typing would turn into shortcuts (Ctrl+A ...)
    $deadline = (Get-Date).AddSeconds(3)
    while ((Get-Date) -lt $deadline) {
        $down = $false
        foreach ($vk in 0x10, 0x11, 0x12, 0x5B, 0x5C) { if (([PK]::GetAsyncKeyState($vk) -band 0x8000) -ne 0) { $down = $true } }
        if (-not $down) { break }
        Start-Sleep -Milliseconds 40
    }

    # Bring the window the user was in back to the front
    if ([PK]::GetForegroundWindow() -ne $target) {
        if ([PK]::IsIconic($target)) { [void][PK]::ShowWindow($target, 9) }
        [PK]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [PK]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)   # lets Windows accept the focus change
        [void][PK]::SetForegroundWindow($target)
        Start-Sleep -Milliseconds 200
    }
    if ([PK]::GetForegroundWindow() -ne $target) { return @{ ok = $false; reason = 'focus' } }

    foreach ($step in $req.steps) {
        if ($null -ne $step.text) { Type-Text ([string]$step.text) }
        elseif ($step.key) { Press-Key ([string]$step.key) }
        Start-Sleep -Milliseconds 60
    }
    return @{ ok = $true }
}

Reply @{ ready = $true }
while ($null -ne ($line = $stdin.ReadLine())) {
    $id = $null
    try {
        $req = $line | ConvertFrom-Json
        $id = $req.id
        if ($req.action -eq 'foreground') { $res = Get-Foreground; $res.ok = $true }
        elseif ($req.action -eq 'type') { $res = Do-Type $req }
        elseif ($req.action -eq 'ping') { $res = @{ ok = $true } }
        else { $res = @{ ok = $false; reason = 'unknown action' } }
    } catch {
        $res = @{ ok = $false; reason = 'error'; message = $_.Exception.Message }
    }
    $res.id = $id
    Reply $res
}
