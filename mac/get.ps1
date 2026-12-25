# Jarvis paa Windows - henter, installerer, forbinder og starter hjaelperen. Koer i PowerShell (ikke som administrator):
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.ps1))) KODE
# Koden faar du i appen: Styring -> Forbind en computer. Koer linjen igen for at opdatere.  Fjern igen: samme linje med  -Fjern
param([string]$Kode = "", [switch]$Fjern)
$ErrorActionPreference = "Stop"
$Hjem = Join-Path $env:USERPROFILE ".jarvis-mac"
$Venv = Join-Path $Hjem "venv"
$Py = Join-Path $Venv "Scripts\python.exe"
$Start = Join-Path ([Environment]::GetFolderPath("Startup")) "Jarvis.vbs"
$Pakke = if ($env:JARVIS_PACKAGE) { $env:JARVIS_PACKAGE } else { "jarvis-mac @ https://github.com/ReneGardos/jarvis/archive/refs/heads/main.zip#subdirectory=mac" }
$env:PYTHONUTF8 = "1"
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

function Stop-Jarvis {
  Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq "wscript.exe" -and $_.CommandLine -like "*Jarvis.vbs*") -or ($_.Name -like "python*" -and $_.CommandLine -like "*jarvis_mac run*") } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Test-Koer([string]$Fil, [string[]]$Arg) { try { & $Fil @Arg 2>$null | Out-Null; return ($LASTEXITCODE -eq 0) } catch { return $false } }

if ($Fjern) { Stop-Jarvis; Remove-Item $Start -ErrorAction SilentlyContinue; Write-Host "Jarvis er stoppet og starter ikke laengere. Fjern ogsaa computeren i appen."; return }

$Tjek = "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
function Find-Python { foreach ($c in @(@("py", "-3"), @("python"), @("python3"))) { $rest = @($c | Select-Object -Skip 1); if (Test-Koer $c[0] ($rest + @("-c", $Tjek))) { return , $c } } return $null }
$P = Find-Python
if (-not $P) {
  Write-Host "> Installerer Python..."
  winget install --id Python.Python.3.12 -e --scope user --accept-package-agreements --accept-source-agreements
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "User") + ";" + [Environment]::GetEnvironmentVariable("Path", "Machine")
  $P = Find-Python
  if (-not $P) { throw "Python kunne ikke findes. Hent det fra python.org, og koer linjen igen." }
}
if (-not (Get-Command tesseract -ErrorAction SilentlyContinue) -and -not (Test-Path "$env:ProgramFiles\Tesseract-OCR\tesseract.exe") -and -not $env:JARVIS_UDEN_TESSERACT) {
  Write-Host "> Installerer Tesseract (laeser skaermens tekst, saa Jarvis kan loese hele opgaver)..."
  try { winget install --id UB-Mannheim.TesseractOCR -e --accept-package-agreements --accept-source-agreements } catch { Write-Host "  Sprunget over - live-styring virker uden." }
}
Write-Host "> Installerer hjaelperen..."
New-Item -ItemType Directory -Force $Hjem | Out-Null
Stop-Jarvis
if (-not (Test-Path $Py)) { $rest = @($P | Select-Object -Skip 1) + @("-m", "venv", $Venv); & $P[0] @rest; if ($LASTEXITCODE) { throw "Kunne ikke lave Python-miljoeet" } }
& $Py -m pip install --quiet --upgrade --disable-pip-version-check $Pakke; if ($LASTEXITCODE) { throw "Installationen mislykkedes" }
& $Py -m jarvis_mac full
if ($Kode) {
  Write-Host "> Forbinder til din Jarvis..."
  $a = @("-m", "jarvis_mac", "pair", $Kode); if ($env:JARVIS_SERVER) { $a += @("--server", $env:JARVIS_SERVER) }
  & $Py @a; if ($LASTEXITCODE) { throw "Kunne ikke forbinde. Lav en ny kode i appen, og proev igen." }
}
$Konf = Join-Path $Hjem "config.json"
if (-not (Test-Path $Konf) -or -not (Select-String -Path $Konf -Pattern '"token": "jdv_' -Quiet)) { throw "Ikke forbundet endnu: lav en kode i appen (Styring), og koer linjen igen med koden." }
$W = Join-Path $Venv "Scripts\pythonw.exe"
@"
Set sh = CreateObject("WScript.Shell")
sh.Environment("Process")("PYTHONUTF8") = "1"
Do
  sh.Run """$W"" -m jarvis_mac run", 0, True
  WScript.Sleep 10000
Loop
"@ | Set-Content -Path $Start -Encoding Unicode
Start-Process wscript.exe -ArgumentList "`"$Start`""
Write-Host "Faerdig. Jarvis starter selv, naar du logger ind. Aabn Styring i appen."
