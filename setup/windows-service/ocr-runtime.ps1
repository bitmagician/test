# Build a self-contained Python runtime, usable by the LocalService account.
function New-FoodOcrRuntime([string]$Target, [string]$Requirements) {
    $existing = Join-Path $Target 'python.exe'
    if (Test-Path -LiteralPath $existing) {
        $packages = Join-Path $Target 'Lib\site-packages'
        if (-not (Get-ChildItem -LiteralPath $packages -Filter 'zxingcpp*.pyd' -File -ErrorAction SilentlyContinue)) {
            $python = Get-Command python.exe -ErrorAction Stop
            & $python.Source -m pip install --disable-pip-version-check --target $packages --platform win_amd64 --python-version 3.10 --implementation cp --abi cp310 --only-binary=:all: 'zxing-cpp==2.3.0'
            if ($LASTEXITCODE -ne 0) { throw 'Barcode dependencies could not be installed.' }
        }
        # Package installers may move files with their original ACLs. Ensure the service can read them.
        & icacls $Target /grant:r '*S-1-5-19:(OI)(CI)RX' /T /C | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not grant OCR runtime access to LocalService.' }
        & $existing -c 'import zxingcpp; from rapidocr import RapidOCR'
        if ($LASTEXITCODE -ne 0) { throw 'Barcode runtime validation failed.' }
        return
    }
    $python = Get-Command python.exe -ErrorAction Stop
    $runtimeUri = 'https://www.python.org/ftp/python/3.10.11/python-3.10.11-embed-amd64.zip'
    $work = Join-Path ([IO.Path]::GetTempPath()) ('food-ocr-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    $zip = Join-Path $work 'python.zip'
    Invoke-WebRequest -Uri $runtimeUri -OutFile $zip
    $stage = Join-Path $work 'runtime'
    Expand-Archive -LiteralPath $zip -DestinationPath $stage
    $packages = Join-Path $stage 'Lib\site-packages'
    New-Item -ItemType Directory -Path $packages -Force | Out-Null
    & $python.Source -m pip install --disable-pip-version-check --target $packages --platform win_amd64 --python-version 3.10 --implementation cp --abi cp310 --only-binary=:all: -r $Requirements
    if ($LASTEXITCODE -ne 0) { throw 'OCR dependencies could not be installed.' }
    Set-Content -LiteralPath (Join-Path $stage 'python310._pth') -Encoding ascii -Value @('python310.zip', '.', 'Lib\site-packages', 'import site')
    & (Join-Path $stage 'python.exe') -c 'from rapidocr import RapidOCR; import onnxruntime; import zxingcpp'
    if ($LASTEXITCODE -ne 0) { throw 'OCR runtime validation failed.' }
    Write-Host 'OCR runtime ready.'
    New-Item -ItemType Directory -Path $Target -Force | Out-Null
    Copy-Item -Path (Join-Path $stage '*') -Destination $Target -Recurse -Force
    & icacls $Target /grant:r '*S-1-5-19:(OI)(CI)RX' /T /C | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not grant OCR runtime access to LocalService.' }
}
