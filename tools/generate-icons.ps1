Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$bitmap = New-Object System.Drawing.Bitmap 1024, 1024
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.ScaleTransform(8, 8)
$shape = New-Object System.Drawing.Drawing2D.GraphicsPath
$shape.AddArc(2, 2, 50, 50, 180, 90)
$shape.AddArc(76, 2, 50, 50, 270, 90)
$shape.AddArc(76, 76, 50, 50, 0, 90)
$shape.AddArc(2, 76, 50, 50, 90, 90)
$shape.CloseFigure()
$gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.RectangleF]::new(2,2,124,124)), ([System.Drawing.ColorTranslator]::FromHtml('#191923')), ([System.Drawing.ColorTranslator]::FromHtml('#302031')), 45
$graphics.FillPath($gradient, $shape)
$ring = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#ff526e')), 8
$graphics.DrawEllipse($ring, 22, 22, 80, 80)
$play = New-Object System.Drawing.Drawing2D.GraphicsPath
$points = [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(53,40), [System.Drawing.PointF]::new(85,62), [System.Drawing.PointF]::new(53,84))
$play.AddPolygon($points)
$playBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ff7187'))
$dotBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ffacbd'))
$graphics.FillPath($playBrush, $play)
$graphics.FillEllipse($dotBrush, 92, 92, 12, 12)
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
$gradient.Dispose()
$ring.Dispose()
$shape.Dispose()
$play.Dispose()
$playBrush.Dispose()
$dotBrush.Dispose()