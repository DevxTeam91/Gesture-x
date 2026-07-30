Add-Type -AssemblyName System.Drawing

$projectRoot = $PSScriptRoot
$iconsDir = Join-Path $projectRoot 'src\assets\icons'
$sourceLogo = Join-Path $iconsDir 'logo.jpeg'

if (-not (Test-Path $iconsDir)) { New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null }

if (-not (Test-Path $sourceLogo)) {
    Write-Host "Error: Could not find source logo at $sourceLogo"
    Write-Host "Please save your image as 'logo.png' in the 'src\assets\icons' folder and run this script again!"
    exit
}

Write-Host "Found logo.png. Generating extension icons..."
$sourceImg = [System.Drawing.Image]::FromFile($sourceLogo)
$sizes = @(16, 32, 48, 128)

foreach ($size in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    
    # High quality resizing
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    
    $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
    $g.DrawImage($sourceImg, $rect)
    
    $g.Dispose()

    $outPath = Join-Path $iconsDir "icon${size}.png"
    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "Saved: $outPath"
}

$sourceImg.Dispose()

Write-Host '--- File sizes ---'
foreach ($size in $sizes) {
    $fp = Join-Path $iconsDir "icon${size}.png"
    $fi = Get-Item $fp
    Write-Host "icon${size}.png: $($fi.Length) bytes"
}
