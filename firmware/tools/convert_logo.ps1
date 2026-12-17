$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$projectRoot=Split-Path -Parent $PSScriptRoot
$source=[System.Drawing.Bitmap]::new((Join-Path $projectRoot 'assets\uts_logo_transparent.png'))
$bitmap=[System.Drawing.Bitmap]::new(64,54)
$graphics=[System.Drawing.Graphics]::FromImage($bitmap)
$graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#D9EFFF'))
$graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$scale=[Math]::Min(64.0/$source.Width,54.0/$source.Height)
$drawWidth=[single]($source.Width*$scale);$drawHeight=[single]($source.Height*$scale)
$graphics.DrawImage($source,[System.Drawing.RectangleF]::new([single]((64-$drawWidth)/2),[single]((54-$drawHeight)/2),$drawWidth,$drawHeight))
$graphics.Dispose()
$bitmap.Save((Join-Path $projectRoot 'assets\uts_logo_tft.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$header=[System.Text.StringBuilder]::new()
[void]$header.AppendLine('// Actual supplied UTS seal, alpha composited on #D9EFFF; aspect ratio preserved.')
[void]$header.AppendLine('#pragma once')
[void]$header.AppendLine('#include <stdint.h>')
[void]$header.AppendLine('#define UTS_LOGO_WIDTH 64')
[void]$header.AppendLine('#define UTS_LOGO_HEIGHT 54')
[void]$header.AppendLine('static const uint16_t uts_logo_rgb565[64*54] = {')
for($y=0;$y -lt 54;$y++){
    [void]$header.Append('  ')
    for($x=0;$x -lt 64;$x++){
        $pixel=$bitmap.GetPixel($x,$y)
        $value=(([int]$pixel.R -shr 3) -shl 11) -bor (([int]$pixel.G -shr 2) -shl 5) -bor ([int]$pixel.B -shr 3)
        [void]$header.Append(('0x{0:X4},' -f $value))
    }
    [void]$header.AppendLine()
}
[void]$header.AppendLine('};')
$output=Join-Path $projectRoot 'main\generated\uts_logo_bitmap.h'
[System.IO.File]::WriteAllText($output,$header.ToString(),[System.Text.UTF8Encoding]::new($false))
$bitmap.Dispose();$source.Dispose()
Write-Output "Generated64x54 RGB565: $output"
