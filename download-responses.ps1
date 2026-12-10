<#
.SYNOPSIS
    Downloads every survey response from the survey worker as CSV into BuildingView's responses folder.
.DESCRIPTION
    Saves <Folder>\survey-responses.csv (replaced on each download; it always holds every response). Then press "Read again" in BuildingView's Survey panel.
    The read key comes from the SURVEY_READ_TOKEN environment variable, or is asked for (typing is hidden). It is never written to disk by this script.
.EXAMPLE
    ./download-responses.ps1 -WorkerUrl https://space-survey.example.workers.dev -Folder "C:\Survey responses"
#>
param(
    [Parameter(Mandatory = $true)][string]$WorkerUrl,
    [Parameter(Mandatory = $true)][string]$Folder,
    # Only this building's responses (its 32-digit id); all buildings when left out.
    [string]$Building = ""
)

$ErrorActionPreference = "Stop"

$Token = $env:SURVEY_READ_TOKEN
if ([string]::IsNullOrWhiteSpace($Token)) {
    $Secure = Read-Host -AsSecureString "Survey read key"
    $Token = [System.Net.NetworkCredential]::new("", $Secure).Password
}
if ([string]::IsNullOrWhiteSpace($Token)) { throw "No read key given." }

if (-not (Test-Path -LiteralPath $Folder -PathType Container)) { throw "The folder does not exist: $Folder" }

$Address = $WorkerUrl.TrimEnd("/") + "/responses.csv"
if ($Building -ne "") { $Address += "?building=" + [uri]::EscapeDataString($Building) }
$OutFile = Join-Path $Folder "survey-responses.csv"

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try {
    Invoke-WebRequest -UseBasicParsing -Uri $Address -Headers @{ Authorization = "Bearer $Token" } -OutFile $OutFile
} catch {
    throw "Download failed: $($_.Exception.Message)"
}
$Rows = (Get-Content -LiteralPath $OutFile | Measure-Object -Line).Lines - 1
Write-Host "Saved $OutFile ($Rows responses). Press 'Read again' in BuildingView's Survey panel."
