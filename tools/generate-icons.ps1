Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$bitmap = New-Object System.Drawing.Bitmap 1024, 1024
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.ScaleTransform(8, 8)
$red = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ff0033'))
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$graphics.FillEllipse($red, 4, 4, 120, 120)
$note = New-Object System.Drawing.Drawing2D.GraphicsPath
$note.StartFigure()
$note.AddLine(68,23,78,23)
$note.AddBezier(78,23,79,35,101,42,101,61)
$note.AddBezier(101,61,101,70,97,77,93,83)
$note.AddBezier(93,83,98,64,84,53,78,46)
$note.AddLine(78,46,78,88)
$note.AddBezier(78,88,78,99,64,108,52,108)
$note.AddBezier(52,108,42,108,36,103,36,95)
$note.AddBezier(36,95,36,83,50,76,60,76)
$note.AddBezier(60,76,63,76,66,77,68,79)
$note.CloseFigure()
$graphics.FillPath($white, $note)
$graphics.Dispose()
foreach ($size in @(16,32,48,128)) {
  $small = New-Object System.Drawing.Bitmap $size, $size
  $draw = [System.Drawing.Graphics]::FromImage($small)
  $draw.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $draw.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $draw.DrawImage($bitmap, 0, 0, $size, $size)
  $small.Save((Join-Path $root "icons/icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $draw.Dispose()
  $small.Dispose()
}
$bitmap.Dispose()
$red.Dispose()
$white.Dispose()
$note.Dispose()