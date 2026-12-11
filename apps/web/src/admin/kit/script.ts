/**
 * "Copy selected photos.bat". A few lines of batch start PowerShell (part of Windows) on the rest of this same file.
 * It only reads, and copies into "Selected - …" folders beside it: nothing is moved, renamed, deleted or overwritten,
 * and nothing is sent anywhere.
 */
const LINES = String.raw`@echo off
setlocal
set "KIT=%~f0"
powershell -NoProfile -Command "$t = [IO.File]::ReadAllText($env:KIT, [Text.Encoding]::UTF8); Invoke-Expression $t.Substring($t.LastIndexOf('#POWERSHELL#'))"
echo.
pause
exit /b
#POWERSHELL#
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetDirectoryName($env:KIT)
$list = Join-Path $root 'selection.csv'
if (-not (Test-Path -LiteralPath $list)) {
  Write-Host 'selection.csv is not here. Keep it in the same folder as this file.'
  return
}

# every original, found by its folder and name without the ending (so a JPG and its RAW go together)
$originals = @{}
$mine = @([IO.Path]::GetFileName($env:KIT), 'selection.csv')
function Add-Originals($folder, $inside) {
  foreach ($item in Get-ChildItem -LiteralPath $folder) {
    if ($item.PSIsContainer) {
      if ($item.Name -notlike 'Selected - *') { Add-Originals $item.FullName ([IO.Path]::Combine($inside, $item.Name)) }
    } elseif ($inside -or $mine -notcontains $item.Name) {
      $key = [IO.Path]::Combine($inside, $item.BaseName)
      if (-not $originals.ContainsKey($key)) { $originals[$key] = @() }
      $originals[$key] += $item
    }
  }
}
Add-Originals $root ''

$copied = 0
$there = 0
$missing = @()
$made = @{}
foreach ($row in Import-Csv -LiteralPath $list -Encoding UTF8) {
  $name = $row.file.Replace('/', '\')
  $into = $row.into
  if ($into -notmatch '^Selected - ' -or $into -match '\.\.') { Write-Host "Skipped a line with an odd folder: $into"; continue }
  $sub = [IO.Path]::GetDirectoryName($name)
  $key = [IO.Path]::Combine($sub, [IO.Path]::GetFileNameWithoutExtension($name))
  $made[$into.Split('\')[0]] = $true
  if (-not $originals.ContainsKey($key)) { $missing += $row.file; continue }
  $target = [IO.Path]::Combine($root, $into, $sub)
  [void][IO.Directory]::CreateDirectory($target)
  foreach ($file in $originals[$key]) {
    $copy = Join-Path $target $file.Name
    if (Test-Path -LiteralPath $copy) { $there++; continue }
    Copy-Item -LiteralPath $file.FullName -Destination $copy
    $copied++
  }
}

foreach ($folder in $made.Keys) {
  $note = [IO.Path]::Combine($root, $folder, 'missing.txt')
  if ($missing.Count -gt 0) {
    [void][IO.Directory]::CreateDirectory((Join-Path $root $folder))
    [IO.File]::WriteAllLines($note, [string[]]$missing, [Text.Encoding]::UTF8)
  } elseif (Test-Path -LiteralPath $note) {
    [IO.File]::WriteAllLines($note, [string[]]@('Nothing is missing.'), [Text.Encoding]::UTF8)
  }
}

Write-Host "$copied files copied."
if ($there -gt 0) { Write-Host "$there were already there and were left alone." }
if ($missing.Count -gt 0) {
  Write-Host "$($missing.Count) chosen photos were NOT found. Their names are in missing.txt."
  Write-Host 'Check that this file is in the same folder you uploaded.'
}
`;

export const KIT_BAT = `${LINES.split('\n').join('\r\n')}`;
