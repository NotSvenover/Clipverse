# Offline Windows OCR. Only return geometry and text for matching in memory.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Read-WinResult($Operation, $Type) {
    $method.MakeGenericMethod($Type).Invoke($null, @($Operation)).GetAwaiter().GetResult()
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$engine) { throw 'OCR unavailable' }
$file = Read-WinResult ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:CLIPVERSE_CHAT_FRAME)) ([Windows.Storage.StorageFile])
$stream = Read-WinResult ($file.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
try {
    $decoder = Read-WinResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Read-WinResult ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Read-WinResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = foreach ($line in $result.Lines) {
        $words = foreach ($word in $line.Words) {
            $r = $word.BoundingRect
            @{text=$word.Text; x=$r.X; y=$r.Y; w=$r.Width; h=$r.Height}
        }
        @{words=@($words)}
    }
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    ConvertTo-Json -InputObject @($lines) -Compress -Depth 5
} finally {
    if ($bitmap) { $bitmap.Dispose() }
    $stream.Dispose()
}
