param([string]$OutputDirectory = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'manifest.json') -Raw | ConvertFrom-Json
$runtimeFiles = @('manifest.json','shared/settings.js','content/adapters.js','content/content.js','content/content.css','popup/popup.html','popup/popup.js','popup/popup.css','icons/16.png','icons/32.png','icons/48.png','icons/128.png','icons/baidu.png','icons/google.png','README.md','LICENSE')
function Write-Package([string]$Destination, $Entries) {
    $stream = [System.IO.File]::Open($Destination, [System.IO.FileMode]::Create)
    $archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
    try {
        foreach ($entry in $Entries) {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $entry.Source, $entry.Name, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    } finally { $archive.Dispose(); $stream.Dispose() }
}
$runtimeEntries = foreach ($relative in $runtimeFiles) {
    $file = Join-Path $PSScriptRoot $relative
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing runtime file: $relative" }
    [PSCustomObject]@{ Source = $file; Name = $relative }
}
$sourceEntries = Get-ChildItem -LiteralPath $PSScriptRoot -File -Recurse | Where-Object { $_.FullName -notmatch '[\\/](node_modules|\.git)[\\/]' } | ForEach-Object {
    [PSCustomObject]@{ Source = $_.FullName; Name = [IO.Path]::GetRelativePath($PSScriptRoot, $_.FullName).Replace('\','/') }
}
$runtimeZip = Join-Path $OutputDirectory "search-cards-$($manifest.version).zip"
$sourceZip = Join-Path $OutputDirectory "search-cards-$($manifest.version)-source.zip"
Write-Package $runtimeZip $runtimeEntries
Write-Package $sourceZip $sourceEntries
Get-Item -LiteralPath $runtimeZip,$sourceZip | Select-Object FullName,Length
