@echo off
rem HearIt Overlay: double-click to show HearIt captions floating on your screen with no box.
rem Close it from its tray icon (bottom-right of the taskbar).
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -Command "$s=[IO.File]::ReadAllText('%~f0'); iex $s.Substring($s.IndexOf('#'+'HEARIT-PS'))"
exit /b
#HEARIT-PS
# HearIt Overlay - shows HearIt Captions floating on your screen with no box.
# Start it with "Start HearIt Overlay.bat". Close it from the tray icon (bottom-right of your taskbar).
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class HearItWin {
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
  public static void ClickThrough(IntPtr h, bool on) {
    int s = GetWindowLong(h, -20);
    s = on ? (s | 0x20 | 0x80000) : (s & ~0x20);
    SetWindowLong(h, -20, s);
  }
}
"@

$port = 47811
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch {
  [System.Windows.MessageBox]::Show("HearIt Overlay is already running (check the tray icon), or another program is using port $port.", "HearIt Overlay") | Out-Null
  exit
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        Title="HearIt Overlay" WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ResizeMode="NoResize" Width="1100" Height="190">
  <Grid ClipToBounds="True">
    <Border Name="Box" CornerRadius="14" Padding="18,8" VerticalAlignment="Bottom" HorizontalAlignment="Center" Background="#00000000">
      <TextBlock Name="Cap" TextWrapping="Wrap" TextAlignment="Center" FontFamily="Segoe UI" FontWeight="SemiBold" FontSize="34" Foreground="White"
                 Text="HearIt Overlay is on. Start captions in the app.">
        <TextBlock.Effect><DropShadowEffect Color="Black" ShadowDepth="0" BlurRadius="6" Opacity="1"/></TextBlock.Effect>
      </TextBlock>
    </Border>
  </Grid>
</Window>
"@
$win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$box = $win.FindName("Box"); $cap = $win.FindName("Cap")
$area = [System.Windows.SystemParameters]::WorkArea
$win.Left = $area.Left + ($area.Width - $win.Width) / 2
$win.Top = $area.Bottom - $win.Height - 40
$script:locked = $false
$win.Add_MouseLeftButtonDown({ if (-not $script:locked) { $win.DragMove() } })

function Set-Lock($on) {
  $script:locked = $on
  $h = (New-Object System.Windows.Interop.WindowInteropHelper $win).Handle
  [HearItWin]::ClickThrough($h, $on)
  $lockItem.Checked = $on
}
function Set-Size($d) { $cap.FontSize = [Math]::Max(14, [Math]::Min(110, $cap.FontSize + $d)); $win.Height = [Math]::Max(120, $cap.FontSize * 1.35 * $script:lines + 40) }

# tray icon
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.SystemIcons]::Information
$tray.Text = "HearIt Overlay"
$tray.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$lockItem = $menu.Items.Add("Lock in place (clicks go through)")
$lockItem.Add_Click({ Set-Lock (-not $script:locked) })
$menu.Items.Add("Bigger text").Add_Click({ $script:userSize += 4; Set-Size 4 }) | Out-Null
$menu.Items.Add("Smaller text").Add_Click({ $script:userSize -= 4; Set-Size -4 }) | Out-Null
$menu.Items.Add("Move to bottom center").Add_Click({ $win.Left = $area.Left + ($area.Width - $win.Width) / 2; $win.Top = $area.Bottom - $win.Height - 40 }) | Out-Null
$menu.Items.Add("-") | Out-Null
$menu.Items.Add("Close HearIt Overlay").Add_Click({ $win.Close() }) | Out-Null
$tray.ContextMenuStrip = $menu
$tray.ShowBalloonTip(4000, "HearIt Overlay is on", "Drag the captions to move them. Right-click this icon to lock, resize or close.", "Info")

$script:lines = 2; $script:userSize = 0
$fonts = @{ geist = "Segoe UI"; inter = "Segoe UI"; poppins = "Segoe UI"; montserrat = "Segoe UI"; nunito = "Segoe UI"; fredoka = "Segoe UI";
  atkinson = "Verdana"; lexend = "Verdana"; verdana = "Verdana"; arial = "Arial"; comic = "Comic Sans MS"; mono = "Consolas";
  serif = "Georgia"; merriweather = "Georgia"; oswald = "Bahnschrift SemiCondensed"; bangers = "Impact" }
$conv = New-Object System.Windows.Media.BrushConverter

function Apply($d) {
  if ($null -ne $d.text) { $cap.Text = [string]$d.text; $cap.Visibility = $(if ($d.text) { "Visible" } else { "Hidden" }) }
  if ($d.size) { $cap.FontSize = [double]$d.size + $script:userSize }
  if ($d.lines) { $script:lines = [int]$d.lines }
  if ($d.font -and $fonts.ContainsKey([string]$d.font)) { $cap.FontFamily = $fonts[[string]$d.font] }
  if ($d.fg) { try { $cap.Foreground = $conv.ConvertFromString([string]$d.fg) } catch {} }
  if ($d.bg) { try { $box.Background = $conv.ConvertFromString([string]$d.bg) } catch {} }
  $win.Height = [Math]::Max(120, $cap.FontSize * 1.35 * $script:lines + 40)
}

$script:task = $listener.GetContextAsync()
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(30)
$timer.Add_Tick({
  while ($script:task.IsCompleted) {
    $ctx = $script:task.Result
    $script:task = $listener.GetContextAsync()
    $res = $ctx.Response
    $res.AddHeader("Access-Control-Allow-Origin", "*")
    $res.AddHeader("Access-Control-Allow-Headers", "content-type")
    $res.AddHeader("Access-Control-Allow-Private-Network", "true")
    $res.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    try {
      if ($ctx.Request.HttpMethod -eq "POST") {
        $body = (New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)).ReadToEnd()
        Apply ($body | ConvertFrom-Json)
      }
      $bytes = [System.Text.Encoding]::UTF8.GetBytes("ok")
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch {}
    $res.Close()
  }
})
$timer.Start()

$win.Add_Closed({ $timer.Stop(); try { $listener.Stop() } catch {}; $tray.Visible = $false; $tray.Dispose() })
$app = New-Object System.Windows.Application
$app.ShutdownMode = "OnMainWindowClose"
$app.Run($win) | Out-Null
