param([string]$CommandsPath,[string]$OutputPath,[int]$Width=1600,[int]$Height=2000,[single]$Scale=1.5)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$folder = Join-Path $root 'assets\wiring'
if (-not $CommandsPath) {$CommandsPath=Join-Path $folder 'draw_commands.json'}
if (-not $OutputPath) {$OutputPath=Join-Path $folder 'Studentlocker_wiring_no_breadboard.png'}
$items = Get-Content -LiteralPath $CommandsPath -Encoding UTF8 -Raw | ConvertFrom-Json
$bitmap = New-Object System.Drawing.Bitmap([int]($Width*$Scale),[int]($Height*$Scale))
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.ScaleTransform($Scale,$Scale)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
function Brush($color) { New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($color)) }
try {
    foreach ($item in $items) {
        switch ($item.type) {
            'rect' {
                $brush = Brush $item.fill
                $pen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml($item.stroke),[single]$item.width)
                try {
                    $graphics.FillRectangle($brush,[single]$item.x,[single]$item.y,[single]$item.w,[single]$item.h)
                    $graphics.DrawRectangle($pen,[single]$item.x,[single]$item.y,[single]$item.w,[single]$item.h)
                } finally { $brush.Dispose(); $pen.Dispose() }
            }
            'line' {
                $pen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml($item.color),[single]$item.width)
                $pen.StartCap = $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
                try {
                    for ($i=1;$i -lt $item.points.Count;$i++) {
                        $a=$item.points[$i-1];$b=$item.points[$i]
                        $graphics.DrawLine($pen,[single]$a[0],[single]$a[1],[single]$b[0],[single]$b[1])
                    }
                } finally { $pen.Dispose() }
            }
            'circle' {
                $brush=Brush $item.fill
                try { $graphics.FillEllipse($brush,[single]($item.x-$item.radius),[single]($item.y-$item.radius),[single]($item.radius*2),[single]($item.radius*2)) }
                finally { $brush.Dispose() }
            }
            'text' {
                $style=if ($item.bold) {[System.Drawing.FontStyle]::Bold} else {[System.Drawing.FontStyle]::Regular}
                $font=New-Object System.Drawing.Font('Microsoft YaHei',[single]$item.size,$style,[System.Drawing.GraphicsUnit]::Pixel)
                $brush=Brush $item.color
                $format=New-Object System.Drawing.StringFormat
                $format.FormatFlags=[System.Drawing.StringFormatFlags]::NoWrap
                $format.Alignment=switch ($item.anchor) {'middle' {[System.Drawing.StringAlignment]::Center} 'end' {[System.Drawing.StringAlignment]::Far} default {[System.Drawing.StringAlignment]::Near}}
                $family=$font.FontFamily
                $baseline=$font.Size*$family.GetCellAscent($style)/$family.GetEmHeight($style)
                try { $graphics.DrawString([string]$item.value,$font,$brush,[single]$item.x,[single]($item.y-$baseline),$format) }
                finally { $font.Dispose();$brush.Dispose();$format.Dispose() }
            }
        }
    }
    $path=$OutputPath
    $bitmap.Save($path,[System.Drawing.Imaging.ImageFormat]::Png)
    Write-Output $path
} finally {$graphics.Dispose();$bitmap.Dispose()}
