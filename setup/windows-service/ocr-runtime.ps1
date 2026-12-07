# Build a self-contained Python runtime, usable by the LocalService account.
function New-FoodOcrRuntime([string]$Target, [string]$Requirements) {
    if (Test-Path -LiteralPath (Join-Path $Target 'python.exe')) { return }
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
    & (Join-Path $stage 'python.exe') -c 'from rapidocr import RapidOCR; import onnxruntime'
    if ($LASTEXITCODE -ne 0) { throw 'OCR runtime validation failed.' }
    Write-Host 'OCR runtime ready.'
    New-Item -ItemType Directory -Path $Target -Force | Out-Null
    Copy-Item -Path (Join-Path $stage '*') -Destination $Target -Recurse -Force
}
