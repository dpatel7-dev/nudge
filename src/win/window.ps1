# nudge's window on Windows: compiles Window.cs (with Windows' own .NET: nothing to install) and opens it.
# nudge starts this with pipes: what nudge says comes in on stdin, what you press goes out on stdout.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions
$refs = @([System.Windows.Forms.Form].Assembly.Location, [System.Drawing.Bitmap].Assembly.Location, [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location)
$dll = $env:NUDGE_WINDOW_DLL
if (-not ('NudgeUI.App' -as [type]) -and $dll) {
  # compiled once and kept (named after the code, so a new nudge compiles its new window)
  try {
    if (-not (Test-Path -LiteralPath $dll)) {
      Get-ChildItem -LiteralPath (Split-Path $dll) -Filter 'window-*.dll' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
      Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:NUDGE_WINDOW_CS)) -ReferencedAssemblies $refs -IgnoreWarnings -ErrorAction Continue -OutputAssembly $dll -OutputType Library | Out-Null
    }
    if (-not ('NudgeUI.App' -as [type])) { Add-Type -LiteralPath $dll | Out-Null }
  } catch { [Console]::Error.WriteLine("(the kept copy didn't work: " + $_.Exception.Message + ")") }
}
if (-not ('NudgeUI.App' -as [type])) {
  Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:NUDGE_WINDOW_CS)) -ReferencedAssemblies $refs -IgnoreWarnings -ErrorAction Continue | Out-Null
}
[NudgeUI.App]::Run()
