$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.IO;
using System.Drawing;
public static class LockerPpm {
  public static void Convert(string source,string destination) {
    byte[] bytes=File.ReadAllBytes(source); int offset=0,lines=0;
    while(lines<3 && offset<bytes.Length) {if(bytes[offset++]==10)lines++;}
    using(Bitmap bitmap=new Bitmap(160,128)) {
      for(int y=0;y<128;y++)for(int x=0;x<160;x++) {
        bitmap.SetPixel(x,y,Color.FromArgb(bytes[offset],bytes[offset+1],bytes[offset+2]));offset+=3;
      }
      bitmap.Save(destination,System.Drawing.Imaging.ImageFormat.Png);
    }
  }
}
'@
$root=Split-Path -Parent $PSScriptRoot
$names=@('A Initialization','B Idle + actual logo','C Verification','D Access granted','E Waiting for removal','F Closing countdown','G Closing movement','H Collection success','I Access denied','J No parcel','K 30-second reminder','L Admin deposit','M Deposit success','N Admin override','O System error')
$sheet=[System.Drawing.Bitmap]::new(1008,1460)
$graphics=[System.Drawing.Graphics]::FromImage($sheet)
$graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#e5e7eb'))
$graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$font=[System.Drawing.Font]::new('Segoe UI',11)
for($index=0;$index -lt 15;$index++){
    $base=Join-Path $root ('test\output\screen_{0:D2}' -f $index)
    [LockerPpm]::Convert(($base+'.ppm'),($base+'.png'))
    $image=[System.Drawing.Bitmap]::new(($base+'.png'))
    $x=8+($index%3)*336;$y=8+[int][Math]::Floor($index/3)*292
    $graphics.DrawString($names[$index],$font,[System.Drawing.Brushes]::Black,[single]$x,[single]$y)
    $graphics.DrawImage($image,[System.Drawing.Rectangle]::new($x,$y+24,320,256))
    $image.Dispose()
}
$output=Join-Path $root 'test\output\tft_all_screens.png'
$sheet.Save($output,[System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose();$font.Dispose();$sheet.Dispose()
Write-Output $output
